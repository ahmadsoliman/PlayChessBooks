# Accounts and the library in Supabase

The app needs an account. The landing page (`/`) and `/about` are open to everyone; every other
screen (library, import, board editor, PDF books, lessons, share links) shows the sign-in form in
place, and opens once the user is in.

## What is stored where

| Data | Where | Who can read it |
| --- | --- | --- |
| Lessons (the whole lesson JSON) | `public.lessons` | its owner |
| Groups | `public.groups` | its owner |
| PDF books: pages scanned, borders, bookmarks, last page | `public.books` | its owner |
| Reading positions ("continue where you left off") | `public.user_settings` | its owner |
| PDFs the user chose to keep, the latest 10 uploaded | Storage bucket `book-files` (private), `<user id>/<book id>.pdf`, PDF only, 50 MB max | its owner |
| Photos and pages sent to be read | backend memory / tmpfs, deleted after reading | nobody |
| Theme choice | browser `localStorage` | - |

Schema and security rules: [`supabase/migrations/`](../supabase/migrations). Every table has Row
Level Security with `select`, `insert`, `update` and `delete` policies for `authenticated` only,
each checking `(select auth.uid()) = user_id` (update checks it before and after, so a row can't
be handed to someone else). `anon` has no grants at all. Storage policies allow a user only the
folder named after their own user id. Deleting a user deletes their rows (`on delete cascade`).

## The backend

`/api/v1/board`, `/extract`, `/jobs/{id}` and `/regions` need `Authorization: Bearer <access
token>` of a signed-in user (`backend/app/auth.py`):

- Tokens signed with an asymmetric key (ES256/RS256, the default for new projects) are checked
  against the project's public keys (`/auth/v1/.well-known/jwks.json`, refreshed every 10
  minutes): signature, `exp`, `iss` = `<SUPABASE_URL>/auth/v1`, `aud` = `authenticated`,
  `role` = `authenticated`, not anonymous.
- Tokens signed with the legacy shared secret (HS256) are checked by Supabase Auth itself
  (`GET /auth/v1/user`), so the backend never holds the JWT secret.
- A job's result is only given to the account that started it. Rate limits and the Gemini cap
  count per account.
- Without `SUPABASE_URL` the backend answers 503 to these endpoints, unless `AUTH_REQUIRED=false`
  (local development only).

`/api/v1/health` and `/api/v1/styles` stay public; `/api/v1/metrics` keeps its own token.

## Settings

| Variable | Where | Value |
| --- | --- | --- |
| `SUPABASE_URL` | backend, `.env` | `https://<project ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | backend, `.env` | `sb_publishable_...` (public) |
| `AUTH_REQUIRED` | backend | `true` (default). `false` only for local development without Supabase |
| `VITE_SUPABASE_URL` | frontend build, `frontend/.env` | same as `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend build | same publishable key |
| `VITE_BOOK_FILES_URL` | frontend build | the address of the Worker in `api/`, to keep PDFs in R2; unset: Supabase Storage |
| `VITE_BILLING_ENABLED` | frontend build | `1` turns on the paid plan: accounts without it get the free tools and 3 free lessons, with lock icons on lessons and the coach that open the free-week window (`frontend/src/lib/billing.ts`, `lib/paywall.ts`). Leave unset until checkout works; self-hosted copies leave it unset |
| `VITE_PADDLE_ENV`, `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_PRICE_MONTH`, `VITE_PADDLE_PRICE_YEAR`, `VITE_PADDLE_PRICE_MONTH_NO_TRIAL`, `VITE_PADDLE_PRICE_YEAR_NO_TRIAL` | frontend build | Paddle checkout (docs/billing.md). Public values; the CSP allows `*.paddle.com` only when the token is set |

Never put the secret key or the `service_role` key anywhere in this app: nothing needs it, and a
`VITE_` variable ends up in the browser. The production compose file passes `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` from `.env` to the frontend build.

## Supabase dashboard settings

In the project's dashboard (Authentication):

1. **URL Configuration:** set *Site URL* to the app's address (e.g. `https://chess.example.com`)
   and add *Redirect URLs* for every address the app runs on, e.g.
   `http://localhost:5173/**`, `http://localhost:4173/**` and `https://chess.example.com/**`.
   With the templates below, the emails link to `/auth/confirm` and `/reset-password`.
2. **Emails:** paste the templates from [supabase/templates](../supabase/templates/README.md)
   (subject and body for each email). Their links carry a one-time token to the app
   (`/auth/confirm`, `/reset-password`), which works in any browser; Supabase's default links
   only work in the browser that asked for the email (PKCE). The app opens both kinds
   (`frontend/src/lib/auth.ts`). Sign-in links ("magic links") need nothing turned on; the
   sign-in screen offers them under *Email me a sign-in link instead*, for existing accounts only.
3. **Sign In / Providers > Email:** keep *Confirm email* on. Keep *Allow anonymous sign-ins* off
   (the app and the backend refuse anonymous users anyway).
   After an email sign-up the app shows `/check-email` (`components/CheckEmailScreen.tsx`):
   where the link went, *send it again* (60 seconds apart, as Supabase allows), the reader's
   webmail, and tips. Signing in before confirming leads there too. The resend uses the same
   Turnstile check as sign-up when CAPTCHA protection is on.
4. **Emails > SMTP:** Supabase's built-in email sender only sends a few emails an hour and is
   meant for testing. Before inviting people, set up your own SMTP server: steps for
   `playchessbooks.site` with Resend are under [Email from your domain](#email-from-your-domain).
5. **Attack Protection:** a CAPTCHA (Cloudflare Turnstile; the app sends its token when
   `VITE_TURNSTILE_SITE_KEY` is set) and *Leaked password protection* (paid plans). Steps in
   [security.md](security.md).

The library keeps every book and its lessons; only the PDF files are limited. Before an upload
the app deletes the account's PDFs uploaded longest ago, so at most 10 (`SAVED_PDFS` in
`frontend/src/lib/billing.ts`) are saved, and sets their books' `has_file` to false. Such a book
still opens on a device that has its own copy; elsewhere it asks for the PDF again.
`book_files_per_user` enforces the same number in the database: raise it before raising
`SAVED_PDFS`. With `VITE_BOOK_FILES_URL` set, the PDFs are in Cloudflare R2 instead, and the Worker
in [api/](../api/README.md) enforces the number (`MAX_FILES`).

Limits per account, the paid-read counts and account deletion are in
[security.md](security.md).

## Sign in with Google

The sign-in and sign-up screens offer *Continue with Google*, and the account page can connect
or disconnect Google. Google sends the reader back to `/auth/confirm?via=google&next=…`, which
finishes signing in (`frontend/src/lib/auth.ts`). Until the provider is turned on, pressing the
button shows "Signing in with Google isn't turned on yet".

1. In the [Google Cloud console](https://console.cloud.google.com/auth/overview), in the project
   that runs the backend, open **Google Auth Platform** and choose *Get started*: app name
   *PlayChessBooks*, your support email, audience **External**, your contact email.
2. **Branding:** upload the logo (`docs/google-oauth-logo.png`, 120×120), app
   home page `https://playchessbooks.site`, privacy policy `https://playchessbooks.site/privacy`,
   terms `https://playchessbooks.site/terms`, authorized domain `playchessbooks.site`.
3. **Data access:** add only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
   These are not sensitive scopes, so Google doesn't review the app.
4. **Clients > Create client:** type *Web application*, name *PlayChessBooks web*. Authorized
   JavaScript origins: `https://playchessbooks.site`. Authorized redirect URIs:
   `https://<project ref>.supabase.co/auth/v1/callback` (shown on Supabase's Google provider
   page). Copy the client ID and client secret.
5. **Audience:** *Publish app*, so that any Google account can sign in, not only test users.
6. Supabase, **Authentication > Sign In / Providers > Google:** turn it on and paste the client
   ID and secret.
7. Supabase, **Authentication > Sign In / Providers**, *Allow manual linking*: turn it on, so
   readers can connect Google to an email account from the account page. (An account with the
   same confirmed email is linked automatically when its owner first uses Google.)
8. Check **URL Configuration > Redirect URLs** covers `https://playchessbooks.site/**`.

Google's consent screen names the redirect host: by default it says "to continue to
`<project ref>.supabase.co`". To show the site's own name, add a Supabase custom domain such as
`auth.playchessbooks.site` (a paid add-on), add its callback
(`https://auth.playchessbooks.site/auth/v1/callback`) as a second redirect URI in step 4, build
the frontend with `VITE_SUPABASE_URL=https://auth.playchessbooks.site`, then submit the branding
for Google's verification (a few business days).

## Where new accounts came from

Every new account saves where its reader came from as `user_metadata.signup_source`
(`frontend/src/lib/signupSource.ts`), kept in memory during the visit (no cookie or storage):

- `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` and `ref` from the address the visit
  started on (the `/yt`, `/tt`, `/ig`, `/th` and `/x` short links, Product Hunt's
  `?ref=producthunt`);
- `referrer`: the site the browser says the visit came from, as a short name (`producthunt`,
  `google`, `reddit`, `x`, `hackernews`, …) or its host name. Never the page;
- `landing`: the first page of the visit (`/`, `/sample`, `/games/opera-game`), without its query,
  and `/lesson` or `/book` without the id;
- `heard`: the reader's answer to the optional "Where did you hear about PlayChessBooks?" on the
  sign-up screen (`tiktok`, `youtube`, `instagram`, `x`, `threads`, `reddit`, `producthunt`,
  `chess-site`, `search`, `friend` or `other`), if they chose one.

Google sign-ups carry these through Google's redirect in `/auth/confirm`'s address. Accounts
with no `signup_source` at all were made before this was added (December 2026) and show as
`not recorded`. The metrics dashboard
(`dashboard_stats()`) counts sign-ups by `utm_source`, else `ref`, else `referrer`, else
`direct`, by campaign and landing page, and by the sign-up answer (`by_heard`). To see them by hand:

```sql
select raw_user_meta_data->'signup_source' as source, count(*)
from auth.users group by 1 order by 2 desc;
```

## Email from your domain

Sign-up confirmations and password resets come from Supabase Auth. To send them as
`no-reply@playchessbooks.site`, use an email sending service and give Supabase its SMTP login.
Cloudflare only *receives* mail on the free plan (Email Routing); its own sending service
(Email Sending, SMTP `smtp.mx.cloudflare.net:465`) sends only to verified addresses unless the
account is on Workers Paid, so it doesn't suit sign-up emails on a free account.

### Namecheap Private Email (the mailbox that came with the domain)

Paid plans send up to 500 emails an hour per mailbox (trial: 20), enough for sign-ups.

1. Namecheap > **Private Email** > your mailbox: create `no-reply@playchessbooks.site` if
   needed. In the mailbox's settings, **Connect third-party apps**: turn on SMTP, and create an
   **app password** (Supabase uses it, not the mailbox's own password).
2. The domain's DNS is on Cloudflare, so Namecheap's mail records must be there too (Cloudflare
   > **DNS** > **Records**, all **DNS only**, grey cloud):

   | Type | Name | Value |
   | --- | --- | --- |
   | `MX` (priority 10) | `@` | `mx1.privateemail.com` |
   | `MX` (priority 10) | `@` | `mx2.privateemail.com` |
   | `TXT` | `@` | `v=spf1 include:spf.privateemail.com ~all` |
   | `TXT` | `privateemail._domainkey` (`default._domainkey` for plans bought before 2 June 2026) | the DKIM key from Private Email's DKIM settings |
   | `TXT` | `_dmarc` | `v=DMARC1; p=none;` |

   Only one SPF `TXT` may exist at `@`; merge any others into it. Don't turn on Cloudflare
   Email Routing: its `MX` records would replace these.
3. Supabase > **Authentication** > **Emails** > **SMTP Settings**: host
   `mail.privateemail.com`, port `465`, username the full address, password the app password,
   sender `no-reply@playchessbooks.site`, sender name `PlayChessBooks`.
4. Raise **Rate Limits** > *emails sent per hour*, and test as in step 6 below.

### Resend

Resend (free plan: 3,000 emails a month, 100 a day):

1. Sign up at <https://resend.com> > **Domains** > **Add domain** > `playchessbooks.site`,
   region *Ireland (eu-west-1)* (next to the Supabase project).
2. Add the DNS records it shows in Cloudflare (**DNS** > **Records**), or use its
   *Auto configure* button for Cloudflare. They are a DKIM `TXT` at `resend._domainkey`, and an
   `MX` and SPF `TXT` at `send` (the bounce address), so they don't clash with Email Routing's
   records on the domain itself. Keep them **DNS only** (grey cloud). Click **Verify**; it
   usually takes a few minutes.
3. Optional but good for delivery: a DMARC record, `TXT` named `_dmarc` with
   `v=DMARC1; p=none;`.
4. Either Resend > **Settings** > **Integrations** > *Supabase* > **Connect** (it fills in
   Supabase's SMTP settings), or **API Keys** > **Create API key** (*Sending access*, domain
   `playchessbooks.site`) and fill in Supabase > **Authentication** > **Emails** >
   **SMTP Settings** by hand:

   | Field | Value |
   | --- | --- |
   | Enable custom SMTP | on |
   | Sender email | `no-reply@playchessbooks.site` |
   | Sender name | `PlayChessBooks` |
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the API key (`re_...`); it stays in Supabase, never in the repo |

5. **Authentication** > **Rate Limits**: with your own SMTP, *emails sent per hour* can go
   up from the default; keep it under Resend's 100 a day.
6. Test: sign up with a new address and use *Forgot password*; both emails should come from
   `no-reply@playchessbooks.site` and link to `https://playchessbooks.site` (`/library` and `/reset-password`).

To receive mail at the domain (e.g. `hello@playchessbooks.site` for the privacy page), turn on
Cloudflare **Email** > **Email Routing** and forward the address to your own inbox. Its `MX`
records go on the domain itself, which is fine next to Resend's records on `send`.

## Moving a library saved in the browser

Libraries saved before accounts stay in the browser's IndexedDB. After signing in, the library
shows "Move to my account": it copies groups, lessons, books, reading positions and kept PDFs
(up to 50 MB each) into the account, then clears the browser's copy.

## Tests

- `backend/tests/test_auth.py`: real ES256 tokens against a stand-in JWKS (good, expired,
  wrong key, wrong issuer or audience, anonymous, `alg: none`), job ownership, per-account
  limits, the HS256 path.
- `frontend/src/lib/cloudRepo.test.ts`: the library against an in-memory stand-in for
  supabase-js with the database's rules (own rows only, foreign keys).
- e2e: built with `VITE_FAKE_AUTH=1`, a stand-in sign-in that keeps the library in the
  browser (`e2e/fixtures/signed-in.json`); `e2e/auth.spec.ts` checks the gate itself.
  `VITE_FAKE_AUTH` is fixed at build time and must never be set for a real build.
