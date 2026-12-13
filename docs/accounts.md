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
| PDFs the user chose to keep | Storage bucket `book-files` (private), `<user id>/<book id>.pdf`, PDF only, 50 MB max | its owner |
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

Never put the secret key or the `service_role` key anywhere in this app: nothing needs it, and a
`VITE_` variable ends up in the browser. The production compose file passes `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` from `.env` to the frontend build.

## Supabase dashboard settings

In the project's dashboard (Authentication):

1. **URL Configuration:** set *Site URL* to the app's address (e.g. `https://chess.example.com`)
   and add *Redirect URLs* for every address the app runs on, e.g.
   `http://localhost:5173/**`, `http://localhost:4173/**` and `https://chess.example.com/**`.
   The confirmation email links back to `/library`, the password-reset email to
   `/reset-password`.
2. **Emails > Reset Password** (the email template): replace the link so it opens the app
   directly with a one-time token, which works in any browser (Supabase's default link only
   works in the browser where the reset was asked for, because of PKCE):

   ```html
   <h2>Reset your password</h2>
   <p>Follow this link to choose a new password for PlayChessBooks:</p>
   <p><a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
   <p>If you didn't ask for this, you can ignore this email.</p>
   ```

   The app reads both kinds of link on `/reset-password` (`frontend/src/lib/auth.ts`), shows a
   form for the new password, then opens the library. A link that expired or was used shows a
   form to send a new one.
3. **Sign In / Providers > Email:** keep *Confirm email* on. Keep *Allow anonymous sign-ins* off
   (the app and the backend refuse anonymous users anyway).
4. **Emails > SMTP:** Supabase's built-in email sender only sends a few emails an hour and is
   meant for testing. Before inviting people, set up your own SMTP server: steps for
   `playchessbooks.site` with Resend are under [Email from your domain](#email-from-your-domain).
5. **Attack Protection:** a CAPTCHA (Cloudflare Turnstile; the app sends its token when
   `VITE_TURNSTILE_SITE_KEY` is set) and *Leaked password protection* (paid plans). Steps in
   [security.md](security.md).

Limits per account, the paid-read counts and account deletion are in
[security.md](security.md).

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
