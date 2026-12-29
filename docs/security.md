# Security and cost controls

What protects the hosted app (Supabase + Cloud Run + Cloudflare, docs/deploy.md), and the
settings that live outside this repository. From the audit of 2026-12-12; each item names its
finding (S1 to S14).

## In the code and the database

| What | Where |
| --- | --- |
| Every table and the `book-files` bucket: a user reaches only their own rows and files (RLS). `authenticated` has only select, insert, update and delete (S10). | `supabase/migrations/` |
| Per-account quotas: 5000 lessons, 10000 books, 1000 groups, 10000 settings, 100 MB of library data, 10 kept PDFs, 16 KB per setting (S7). | `private.limits`, triggers in `20261213104535_limits_and_account_deletion.sql`, books raised in `20261226150000_more_books.sql` |
| Paid reads (LlamaParse, Gemini) counted in the database per account and per reader per UTC day, so restarts and deploys don't reset them (S2). Fails closed: if the count can't be checked, no paid read runs. | `public.take_paid_read`, `backend/app/providers/budget.py` |
| AI coach questions counted in the database per account and for the whole app per UTC day (`coach_per_user_per_day`, `coach_per_day`), plus 6 a minute per account; fails closed. Every move in an answer is checked with python-chess (docs/ai-coach.md). | `public.take_coach_call`, `backend/app/coach/` |
| The W/B marker is never sent to a paid reader (S5). | `backend/app/pipeline/run.py` `_read_marker` |
| One queued or running read per account (S6). | `backend/app/api/routes.py` `MAX_ACTIVE_JOBS` |
| LlamaParse jobs are deleted once read (S1). | `LlamaParseReader._delete` |
| Users can delete their account (S8): the app removes their kept PDFs, then `public.delete_my_account()` deletes the user and, by cascade, their library. | `/account`, `frontend/src/lib/auth.ts` `deleteAccount` |
| CSP allows only this app's Supabase project, the API, and Turnstile when it is on (S11). | `frontend/csp.config.ts` |
| Privacy policy and terms (S1). | `/privacy`, `/terms`, `frontend/src/components/LegalScreen.tsx` |
| The daily database backup signs in with a role that can only read and to Google with an account that can only write to one private bucket; its public log holds no row and no count. | `deploy/db-backup/`, `.github/workflows/backup-db.yml` |
| CI token is read-only; the CLA bot skips only `*[bot]` accounts (S12). | `.github/workflows/` |
| The backend container runs as an unprivileged user (S13); CI builds and starts the image. | `backend/Dockerfile`, CI job `backend-image` |
| The board model download is checked against its SHA-256 (S9). | `backend/scripts/fetch_models.py` |
| Dependabot update pull requests for npm, uv, Actions and Docker (S9). | `.github/dependabot.yml` |
| Every third-party action is pinned to a commit SHA, with its version in a comment; Dependabot keeps the SHAs current (S9). | `.github/workflows/` |

Change a limit with SQL (Supabase dashboard, SQL editor):

```sql
update private.limits set value = 60 where name = 'paid_reads_per_user_per_day';
select * from private.limits;
-- Today's paid reads:
select * from private.paid_reads_by_reader where day = current_date;
-- AI coach questions per account per day, and today's total:
update private.limits set value = 60 where name = 'coach_per_user_per_day';
select * from private.coach_calls_by_day where day = current_date;
```

## Settings to make by hand

These can't be changed from the repository. Each takes a minute or two.

1. **Protect `main` (S3).** Every push to `main` deploys the backend. GitHub > Settings > Rules >
   Rulesets > New ruleset > **Import a ruleset**, and pick
   [`docs/github/ruleset-main.json`](github/ruleset-main.json). It requires a pull request and
   the CI checks (backend, frontend, e2e, generated files, SPDX) before anything lands on
   `main`. No approval is needed, so you can still merge your own pull requests.
2. **Dependabot alerts and security updates (S9).** GitHub > Settings > Code security: turn on
   *Dependabot alerts* and *Dependabot security updates*.
3. **Spending caps at the providers (S2).** A second limit in case the app's own counts are
   ever bypassed:
   - LlamaCloud: in the dashboard's billing or usage settings, set a monthly credit or spend
     limit if your plan offers one, and an alert.
   - Gemini: Google Cloud console > APIs & Services > Generative Language API > Quotas: lower
     *requests per day* to about the `gemini_per_day` limit (plus `coach_per_day` when the
     AI coach is on).
   - Google Cloud billing budget with email alerts (docs/deploy.md, "Budget alert").
4. **CAPTCHA and leaked passwords (S4).**
   - Cloudflare dashboard > Turnstile > Add widget, for your site's host name. Copy the site key
     and the secret key.
   - Supabase dashboard > Authentication > Attack Protection: turn on *CAPTCHA protection*,
     provider *Turnstile*, paste the **secret** key.
   - Set the **site** key as `VITE_TURNSTILE_SITE_KEY` in the frontend build (Cloudflare Workers
     Builds > Settings > Variables, or `TURNSTILE_SITE_KEY` in `.env` for Docker) and
     rebuild. Turn on the Supabase setting and deploy the frontend together: with only one of
     them, sign-in fails.
   - Same page: *Leaked password protection* (paid plans).
5. **Contact address.** Set `VITE_CONTACT_EMAIL` in the frontend build so `/privacy` and
   `/terms` show an address instead of GitHub issues.
