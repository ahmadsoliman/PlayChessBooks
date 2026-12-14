# Billing: paid access

PlayChessBooks has one plan: access or no access. There is no free tier. A new account starts a
7-day free trial after entering a card, then pays $4.99 a month or $39.99 a year, with prices set
per country in Paddle. Paddle is the merchant of record: it sells to the customer, charges and
files VAT and sales tax, and pays the business in Egypt. The full plan and the reasons behind it
are in the "PlayChessBooks monetization: technical audit and payments plan" doc.

Self-hosted copies of this code have no billing: it stays off unless you turn it on.

## What is built

| Piece | Where | State |
| --- | --- | --- |
| Access in the database | `supabase/migrations/20261214170000_billing_access.sql` | This PR |
| Paddle webhook (Edge Function `billing-webhook`) | `supabase/functions/` | Next |
| `require_access` in the backend, `/billing/*` endpoints | `backend/app/` | Next |
| Pricing page, trial screen, checkout, account billing | `frontend/src/lib/billing.ts` and screens | Pricing thread, then checkout |
| Trial reminder, grace period job, emails | | Later |

## How access works

- `public.subscriptions`: one row per account, its latest Paddle subscription. Only the webhook
  writes it (service role); users can read their own row.
- `private.grants`: access given by hand (`until` null = no end).
- `private.has_access(user)`: true when billing is off, or the account has a current grant, an
  active subscription, a trial (until a day after its end date, in case Paddle's update is
  late), or a failed renewal less than `past_due_grace_days` (7) old.
- `public.my_access()`: what the app shows, one row: `has_access`, `status` (`none`, `trialing`,
  `active`, `past_due`, `canceled`, `granted`), `trial_ends_at`, `current_period_end`,
  `cancel_at_period_end`, `interval`. Add columns at the end only; the frontend depends on these.

Without access an account keeps everything it has: it can sign in, read its library, export,
delete lessons and delete the account. It cannot add or change lessons, books or groups (the
database answers `NO_ACCESS: ...`), keep new PDFs, read pages, or ask the coach.

## Limits with access

All in `private.limits`, changed with one `update`:

| Limit | Value |
| --- | --- |
| `paid_reads_per_user_per_month` | 300 pages |
| `paid_reads_per_user_per_day` | 40 reads |
| `coach_per_user_per_day` | 40 questions |
| `book_files_per_user` | 10 PDFs |
| `lessons_per_user` | 5,000 |

`take_paid_read(reader, p_new_page)` counts a page against the month only when `p_new_page` is
true. The backend passes false for the fallback or cross-check reader, which reads a page the
main reader has already counted.

## Launch

1. Apply the migration (billing stays off, nothing changes for anyone).
2. Build and test the webhook, checkout and screens against Paddle's sandbox.
3. When everything is live, run once in the SQL editor:

   ```sql
   select private.launch_billing();
   ```

   It gives every account that exists at that moment lasting access (existing accounts become
   paid accounts) and switches billing on. Accounts created after that start with the trial.

## Testing the migration

`supabase/tests/run.sh` applies every migration to a local Postgres with a small Supabase stub
and runs `supabase/tests/*.test.sql`:

```sh
PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
```
