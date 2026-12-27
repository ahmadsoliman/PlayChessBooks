# Billing: paid access

PlayChessBooks is free to use with an account, except making lessons (past 3 free ones), Guess the
move on your own lessons, and the AI coach, which come with one plan. The plan starts with a 7-day
free trial after entering a card (once per person), then pays $4.99 a month or $39.99 a year, with
prices set per country in Paddle. Paddle is the merchant of record: it sells to the customer,
charges and files VAT and sales tax, and pays the business in Egypt. The full plan and the reasons
behind it are in the "PlayChessBooks monetization: technical audit and payments plan" doc.

Self-hosted copies of this code have no billing: it stays off unless you turn it on.

## What is built

| Piece | Where | State |
| --- | --- | --- |
| Access in the database | `supabase/migrations/20261214170000_billing_access.sql` | Applied |
| Webhook writes subscriptions: `public.billing_apply_event` | `supabase/migrations/20261215120000_billing_webhook.sql` | Applied |
| Paddle webhook (Edge Function `billing-webhook`) | `supabase/functions/billing-webhook/` | Deployed |
| `POST /api/v1/billing/cancel`, `/keep`, `/repeat-trial/cancel`, `/portal` | `backend/app/billing.py` | Built |
| Pricing page, free-week window (`PaywallDialog`), library banner, lock icons, account billing | `frontend/src/components/billing/`, `AccountScreen.tsx` | Built |
| Checkout (Paddle.js), cancel button, portal link | `frontend/src/lib/billing.ts`, `lib/paddle.ts` | Built |
| Trial reminder email, two days before the free week ends | `supabase/functions/trial-reminders/`, `supabase/migrations/20261215170000_trial_reminders.sql` | Built |
| Free tier: 3 free lessons, free tools | `supabase/migrations/20261218120000_free_tier.sql` | Built |
| One free week per person | `supabase/migrations/20261227130000_one_free_week.sql` | Built |
| Grace job | | Later |

## How access works

- `public.subscriptions`: one row per account, its latest Paddle subscription. Only the webhook
  writes it (service role); users can read their own row.
- `private.grants`: access given by hand (`until` null = no end).
- `private.has_access(user)`: true when billing is off, or the account has a current grant, an
  active subscription, a trial (until a day after its end date, in case Paddle's update is
  late), or a failed renewal less than `past_due_grace_days` (7) old.
- `public.my_access()`: what the app shows, one row: `has_access`, `status` (`none`, `trialing`,
  `active`, `past_due`, `canceled`, `granted`), `trial_ends_at`, `current_period_end`,
  `cancel_at_period_end`, `interval`, the free lessons, `free_week_used`, and
  `repeat_trial_ends_at` / `repeat_trial_interval` (a second free week that will charge). Add
  columns at the end only; the frontend depends on these.

## The free tier

What a signed-up account gets without the plan, enforced where it says:

| Feature | Free account | Enforced |
| --- | --- | --- |
| Open PDF books, any number of them, with the latest `book_files_per_user` PDF files saved, bookmarks, groups | Yes | Database (no access trigger on books and groups) |
| Analyze / Explore, Play vs computer, Set up a position, open any board | Yes | Runs in the browser |
| Make a lesson (read a page into a lesson, save a sample or shared lesson) | 3 free lessons | Database: `lessons_access` trigger answers `FREE_LESSONS_USED: ...` |
| Pages read by the AI | Only toward a free lesson (`free_page_reads_per_account`, 15) | `take_page_read` answers -2, backend says `NO_ACCESS` |
| Study (Guess the move) | On the free lessons, the sample and shared lessons | In the app |
| AI coach | No | `take_coach_call` answers -2, backend 403 `NO_ACCESS` |

Free lessons are counted in `private.free_usage`, which no user can read, twice: against the
account (`user:<id>`) and against a SHA-256 hash of its normalized email (`email:<hash>`), and the
larger count wins. Normalizing lowercases the address, drops a `+tag` on every domain, maps
googlemail.com to gmail.com and drops the dots on Gmail. The email row stays after the account
is deleted, so deleting and signing up again, or a `+tag`/dot variant of the same Gmail address,
doesn't give new free lessons. Each saved free lesson is marked `lessons.free = true`; saving a
lesson again (same id) doesn't count twice, and deleting a lesson doesn't give it back.

`my_access()` adds `free_lessons_left` and `free_lesson_ids` (the lessons Study is open for).

Deploy order for the free tier: apply the migration, then deploy the backend, then the
frontend. Before the migration the backend falls back to `take_paid_read`, and the app treats a
missing `free_lessons_left` as 0.

An account with no plan keeps everything it has: it can sign in, read its library, export,
delete lessons and delete the account, and use every free tool above.

## Limits with access

All in `private.limits`, changed with one `update`:

| Limit | Value |
| --- | --- |
| `paid_reads_per_user_per_month` | 300 pages |
| `paid_reads_per_user_per_day` | 40 reads |
| `coach_per_user_per_day` | 40 questions |
| `book_files_per_user` | 10 PDFs (the latest uploaded; the app deletes the oldest file to make room, books and lessons stay) |
| `lessons_per_user` | 5,000 |

| `free_lessons_per_account` | 3 lessons |
| `free_page_reads_per_account` | 15 pages |

`take_page_read(reader, p_new_page)` answers 0 or more (allowed), -1 (a limit, or an unknown
reader), -2 (no plan and no free lessons or free reads left; the backend answers `NO_ACCESS` and
logs `READ_NO_ACCESS`) or -3 (signed out). Without the plan a page counts against the free reads
only when `p_new_page` is true. `take_paid_read` is the old yes/no version, kept for a backend
that is older than the migration. Either counts a page against the month only when `p_new_page` is
true. The backend passes false for the fallback or cross-check reader, which reads a page the
main reader has already counted.

Reading a lesson's page again (*Read the text again*, `POST /extract` with `rereadOf`) goes
through `take_page_reread(reader, lesson, run, p_new_page)` instead. It works once per lesson, for
good: `private.page_rereads` keeps the first reading's `run`, and any other is answered -4 (-5: no
such lesson in the account). It counts as a page like any other, but needs no unused free lesson,
so the third free lesson can be read again too. Before its migration is applied only that button
fails.

## Paddle

How a subscription reaches the app:

1. The reader presses *Start your free week* (or *Start again*, see below). `startCheckout()`
   opens Paddle.js checkout with the price for the chosen period, the account's email, and
   `customData.user_id`.
2. Paddle sends `subscription.created` (status `trialing`) and later updates to the
   notification destination, the Edge Function `billing-webhook`. It checks the
   `Paddle-Signature` header (HMAC-SHA256 of `ts:body`, at most 5 minutes old) with
   `PADDLE_WEBHOOK_SECRET` and passes the event to `public.billing_apply_event`, which logs it
   once (`private.billing_events`, keyed by event id), ignores events older than the row, and
   upserts `public.subscriptions`. A database error answers 500, so Paddle retries.
3. The app asks `my_access()` again every 1.5 s for half a minute, then opens the library.

Cancel: *Cancel subscription* on /account asks first, then calls `POST /billing/cancel`, which
cancels at the end of the period (a paused subscription: at once). *Manage billing* opens Paddle's
customer portal (card, invoices, switch monthly/yearly) from `POST /billing/portal`. *Keep my plan*
takes back a cancel while the free week or the paid period still runs: it says what is charged and
when, then `POST /billing/keep` removes the scheduled change in Paddle. All use the account's own
token to read its row, then the Paddle API key.

### One free week

The free week is part of a Paddle price (`trial_period`), and Paddle gives it to every checkout
with that price, so the app keeps track of who has had theirs:

- **Checkout.** There are two prices for each period, with the same amounts in every country: with
  the free week, and without it (paid on the day). `startCheckout()` reads `my_access()` again and
  takes the second kind when `free_week_used` is true. If that price isn't set, or the account
  can't be read, checkout doesn't open. Buttons and notes follow the same flag, so nothing says
  "free week" to a reader who will pay today.
- **Who has had one.** `private.free_weeks` keeps the subscription id of a person's free week,
  under the account and under the hash of its normalized mailbox, like the free lessons, and
  outlives the account. The same subscription is always the same free week: support can move its
  dates, and the account can change its email. `free_week_used` is also true for an account that
  has had any subscription.
- **The webhook.** Another free week that starts all the same goes to `public.repeat_trials`. It
  gives no access and leaves the account's own subscription alone. The library, the account page
  and the window after checkout say so, say what Paddle will charge and when, and cancel it at once
  (`POST /billing/repeat-trial/cancel`), before anything is charged. The reminder email goes out
  for it too. If it is left alone, Paddle's first payment (`active`) makes it the account's
  subscription like any other. If that payment fails there are no grace days; after a payment
  there are.

Nothing is charged, activated or cancelled in Paddle without the reader pressing the button for it.
To give someone more time, move the end of their free week in Paddle or add a row to
`private.grants`.

Going live, in this order (each step works without the next):

1. `setup.py` adds the two prices without a free week. From then on don't run an older copy of
   the script: it knew one price per period and could change the wrong one. If a Paddle discount
   is limited to the old yearly or monthly price, add the new one to it.
2. Set `VITE_PADDLE_PRICE_MONTH_NO_TRIAL` and `VITE_PADDLE_PRICE_YEAR_NO_TRIAL` for the site's
   build.
3. Merge: the site and the backend deploy. An account with an ended plan now pays on the day.
4. Apply `20261227130000_one_free_week.sql`. Free weeks already running go on as they are.

### Settings

| Setting | Where | What |
| --- | --- | --- |
| `PADDLE_WEBHOOK_SECRET` | Supabase > Edge Functions > Secrets | The notification destination's secret key |
| `paddle-api-key` → `PADDLE_API_KEY` | GCP Secret Manager, Cloud Run | Server API key (Paddle > Developer tools > Authentication) |
| `PADDLE_ENV` | Cloud Run | `sandbox` (default) or `production` |
| `VITE_PADDLE_ENV`, `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_PRICE_MONTH`, `VITE_PADDLE_PRICE_YEAR`, `VITE_PADDLE_PRICE_MONTH_NO_TRIAL`, `VITE_PADDLE_PRICE_YEAR_NO_TRIAL` | frontend build | Public. Without a token the CSP doesn't allow Paddle and checkout says it isn't open. Without the `NO_TRIAL` prices only starting again is closed: checkout never falls back to the free week |

### Setting up Paddle (sandbox first, then the same in live)

The plan lives in `deploy/paddle/plan.json`: product, the monthly and yearly prices, each with the
free week and without it, and the country prices (amounts include tax). `deploy/paddle/setup.py`
makes a Paddle account match it, creating or updating by name, so it is safe to run again after
changing the file:

```sh
PADDLE_API_KEY=... python3 deploy/paddle/setup.py --env sandbox \
  --supabase-url https://zozuecpvrtxhiucodnah.supabase.co --dry-run   # then without --dry-run
```

It sets up the product and prices, the notification destination for `billing-webhook`
(`subscription.*`, `transaction.completed`, `adjustment.*`) and a client-side token, then prints
the IDs and the settings to copy. It never prints the webhook's secret key: copy that from
Developer tools > Notifications (destination > Edit) into Supabase. The API key needs write
access to products, prices, customers, subscriptions, transactions, notification settings and
client tokens.

By hand, in the dashboard (Paddle has no API for these): Checkout > Checkout settings, *Default
payment link* `https://playchessbooks.site/pricing` (the page opens `?_ptxn=` links), and the
site's domain approved.

The API key also goes to Cloud Run (cancel and billing portal):

```sh
read -s KEY && printf %s "$KEY" | gcloud secrets versions add paddle-api-key --data-file=- \
  --project playchessbooks-20199 && unset KEY   # "secrets create" the first time
gcloud run services update playchessbooks-api --region europe-west1 \
  --update-secrets PADDLE_API_KEY=paddle-api-key:latest --update-env-vars PADDLE_ENV=sandbox
```

Deploy the database function and the Edge Function before merging anything that needs them (a
merge deploys the backend):

```sh
supabase db push   # or apply the billing migrations in the SQL editor
supabase functions deploy billing-webhook --no-verify-jwt
```

`--no-verify-jwt`: Paddle sends no Supabase token; the signature is the check.

Sandbox test card: 4242 4242 4242 4242, any future date, any CVC.

Prices include tax (each price's tax mode is *internal*): a reader pays the price they see, and
Paddle takes the tax out of it.

### Trial reminder email

Paddle sends no reminder before a trial of 7 days or less ends, so we send our own, two days
before (the pricing page promises it). The Edge Function `trial-reminders` claims the due
trials with `public.trial_reminders_claim()` (each once: a free week that renews and ends in 12
to 48 hours), emails each reader through SMTP, and releases any it couldn't send. The email is
generated with the auth emails: edit `TRIAL_ENDING` in `supabase/templates/build.py`, then run
it. With `PADDLE_API_KEY` set the email names the reader's real first charge (their currency,
tax included), else the US$ list price.

1. Apply `20261215170000_trial_reminders.sql`.
2. Edge Function secrets: `SMTP_HOST`, `SMTP_PORT` (465: Supabase blocks 25 and 587), `SMTP_USER`,
   `SMTP_PASS` (the same mailbox the auth emails use), `MAIL_FROM`
   (`PlayChessBooks <no-reply@playchessbooks.site>`), `SITE_URL`, `CRON_SECRET` (any long random
   string), and optionally `PADDLE_API_KEY`, `PADDLE_ENV`.
3. `supabase functions deploy trial-reminders --no-verify-jwt`
4. Run it every hour (SQL editor; Database > Extensions: `pg_cron`, `pg_net`). Keep the secret in
   Vault rather than in the job:

   ```sql
   select vault.create_secret('<CRON_SECRET>', 'trial_reminders_cron_secret');
   select cron.schedule('trial-reminders', '17 * * * *', $$
     select net.http_post(
       url := 'https://zozuecpvrtxhiucodnah.supabase.co/functions/v1/trial-reminders',
       headers := jsonb_build_object('Authorization', 'Bearer ' || (
         select decrypted_secret from vault.decrypted_secrets
          where name = 'trial_reminders_cron_secret')))
   $$);
   ```

Test: `node --experimental-strip-types supabase/functions/trial-reminders/fill.test.ts`, and
`supabase/tests/trial_reminders.test.sql`.

## Launch

Billing stays off (`billing_enabled = 0`: everyone has access) until the last step.

1. Live Paddle account verified, domain approved, default payment link set (as above).
2. `setup.py --env production` with the live API key. Then, with the IDs it prints:
   - Supabase Edge Function secrets: `PADDLE_WEBHOOK_SECRET` = `<live key>,<sandbox key>` (the
     webhook accepts either while both destinations exist), `PADDLE_API_KEY` = live key,
     `PADDLE_ENV=production` (the trial reminder shows the real first charge).
   - Cloud Run: new version of `paddle-api-key` with the live key, `PADDLE_ENV=production`, and
     `PADDLE_ENV: production` in `deploy/cloudrun.env.yaml`.
   - Cloudflare build variables: `VITE_PADDLE_ENV=production`, the live client token and price
     IDs; rebuild.
3. Leave the sandbox: in the sandbox, cancel the test subscriptions and deactivate the
   notification destination, set `PADDLE_WEBHOOK_SECRET` to the live key alone, then clear the
   test rows (SQL editor):

   ```sql
   delete from public.subscriptions;      -- only sandbox test rows exist before launch
   delete from private.billing_events;
   ```
4. Buy once with a real card, check the row (`trialing`), cancel, and refund it in Paddle if it
   was charged.
5. Run once:

   ```sql
   select private.launch_billing();
   ```

   It gives every account that exists at that moment lasting access (existing accounts become
   paid accounts) and switches billing on. Accounts created after that start with the trial.

## Tests

- Database: `supabase/tests/run.sh` (below) runs `billing_access` and `billing_webhook` tests.
- One free week: `supabase/tests/one_free_week.test.sql`, `src/lib/checkout.test.ts` (which price
  checkout opens with), and `python3 deploy/paddle/test_setup.py` (the prices, no Paddle needed).
- Webhook signature: `node --experimental-strip-types supabase/functions/billing-webhook/signature.test.ts`.
- Backend: `backend/tests/test_billing.py` fakes Supabase and Paddle.
- Frontend: `src/lib/billing.test.ts`, `src/csp.test.ts`, and `e2e/account.spec.ts` (fake
  access in `localStorage['pcb-e2e-access']`).

## Testing the migration

`supabase/tests/run.sh` applies every migration to a local Postgres with a small Supabase stub
and runs `supabase/tests/*.test.sql`:

```sh
PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
```
