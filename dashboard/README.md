# PlayChessBooks metrics dashboard

A private page for the site's owner that puts the numbers from every service in one place:
accounts, subscribers and conversions, revenue, visitors, uptime, errors and warnings, AI usage
and server time. It also emails about errors. It is its own Cloudflare Worker (`playchessbooks-dashboard`), separate
from the website, and it changes nothing on the site.

It shows aggregates only: no email, name or account id of any reader.

## What it shows and where each number comes from

| Section | Numbers | Source |
| --- | --- | --- |
| Right now | Website up or down, API requests and failures today, server and browser errors today, failed payments, failed Paddle webhooks | Uptime checks, the API's Worker, Paddle |
| Accounts and subscribers | Accounts, new this week, active, on the free week, paying, trial → paid, account → free week, visitor → account, lessons and books; accounts over time, sign-ups and free weeks per day, the funnel (account → lesson → all free lessons used → free week → paying), free lessons used, where sign-ups came from (`utm_source`, `ref` or referring site; all time, last 7 days, by post and by first page), sign-in method | Supabase, through `public.dashboard_stats()` |
| Revenue | Monthly recurring revenue, what trials would add, earnings after tax and Paddle's fee, tax and fees, subscriptions by status, set to cancel, earnings per day, monthly vs yearly | Paddle API (read only) |
| Visitors and traffic | Unique visitors, page views, real visits, requests and cache, threats blocked, edge errors, countries, top pages, referrers, devices and browsers, Core Web Vitals | Cloudflare GraphQL Analytics (zone analytics and Web Analytics) |
| Uptime and errors | The website's uptime % per day, response times and failed checks; backend requests, 5xx, p95 latency; errors, warnings and browser errors per day; the latest error lines; Cloudflare 5xx paths | The dashboard's own checks of the website (D1), the API's Worker (D1, below); for the days on Cloud Run, Cloud Monitoring and Cloud Logging |
| AI reading and server time | Pages read (today, this month, most by one reader against the limit), coach questions, pages by reader, calls to Google APIs (Gemini, Vision), how long the servers ran | Supabase, Cloud Monitoring, Cloudflare's container metrics |

The dashboard never calls the API itself: each call would wake its sleeping container, which is
billed until it sleeps again. Instead, Cloudflare sends this Worker a trace of every run of the API's
Worker (`tail_consumers` in `api/wrangler.jsonc`). From those it counts requests, failures and
response times, and keeps the errors and warnings that the backend logged (`src/sources/server.ts`).
Counts are kept for 90 days, log lines for 30.

Each source loads on its own: one that isn't set up or fails shows a note, and the rest still
show. The page asks again every 5 minutes; numbers are kept for 2 minutes between requests.

Time ranges: 7, 30 or 90 days, in UTC days. Cloudflare answers its per-visit datasets (Web
Analytics, Workers, recent errors) for at most 31 days on the free plan, so those parts cover at
most the last 31 days.

## How it is kept private

- **Cloudflare Access** sits in front of the Worker and asks for a one-time code sent to your
  email (or a Google sign-in) before the page opens.
- **The Worker checks it again.** Every request needs a valid Access token (signature,
  audience, issuer, expiry) for an email in `ADMIN_EMAILS`. Until `ACCESS_TEAM_DOMAIN` and
  `ACCESS_AUD` are set, every request gets 403: it fails closed.
- **Keys are Worker secrets**, never in this repository. Each key can only read.
- The page sets a strict Content Security Policy (its own script only, by nonce), no caching, and
  no indexing.

## Setting it up

You need Node 22 and the repository on your Mac. All commands run in `dashboard/`.

```sh
cd dashboard
npm ci
npx wrangler login
```

### 1. The database function

`supabase/migrations/20261219120000_dashboard_stats.sql` adds one read-only function that only
the service role can call. It is applied to the live project (Dec 19, 2026).

### 2. The uptime database (D1)

Already made for playchessbooks.site (its id is in `wrangler.jsonc`). For a new account:

```sh
npx wrangler d1 create pcb-dashboard
```

Copy the `database_id` it prints into `wrangler.jsonc`, then create the tables. Run this again
whenever `schema.sql` has a new one; it changes nothing that is there:

```sh
npx wrangler d1 execute pcb-dashboard --remote --file schema.sql
```

### 3. Read-only keys

Make each key, then add it as a secret: in the Cloudflare dashboard (Workers & Pages →
playchessbooks-dashboard → Settings → Variables and Secrets → Add, type *Secret*), or with
`npx wrangler secret put NAME` and paste it when asked.

| Secret | Where to make it |
| --- | --- |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys → *New secret key*, named `dashboard`. You can revoke it on its own later. |
| `PADDLE_API_KEY` | Paddle (live) → Developer tools → Authentication → API keys → *New API key*, named `Dashboard (read only)`, with only these permissions: **Subscriptions: Read**, **Transactions: Read**, **Notifications: Read**. |
| `CF_API_TOKEN` | Cloudflare → My Profile → API Tokens → *Create Token* → *Custom token*. Permissions: **Account → Account Analytics → Read** and **Zone → Analytics → Read**. Zone resources: *Specific zone → playchessbooks.site*. |
| `GCP_SA_KEY` | A service account that can only read metrics and logs. Run the commands below, then paste the whole contents of `pcb-dashboard.json` as the secret and delete the file. |

```sh
PROJECT=playchessbooks-20199
gcloud iam service-accounts create pcb-dashboard --project "$PROJECT" \
  --display-name "Metrics dashboard (read only)"
for role in roles/monitoring.viewer roles/logging.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member "serviceAccount:pcb-dashboard@$PROJECT.iam.gserviceaccount.com" --role "$role"
done
gcloud iam service-accounts keys create pcb-dashboard.json \
  --iam-account "pcb-dashboard@$PROJECT.iam.gserviceaccount.com"
```

### 4. Deploy, then lock it with Cloudflare Access

```sh
npx wrangler deploy
```

(Deployed once already on Dec 19, 2026; run it again after changing the code.) It answers 403
to everyone until Access is set up:

1. In the Cloudflare dashboard open **Zero Trust**. The first time, choose a team name (this
   gives you `<team>.cloudflareaccess.com`) and the **Free** plan (up to 50 people). Cloudflare
   may ask for a payment method even for the free plan; it charges nothing on Free.
2. Workers & Pages → playchessbooks-dashboard → Settings → Domains & Routes → `workers.dev` →
   **Enable Cloudflare Access**. Then *Manage Cloudflare Access*: make sure the policy allows
   only your email.
3. In Zero Trust → Access → Applications → the dashboard's application, copy the
   **Application Audience (AUD) Tag**.
4. Add three more secrets: `ACCESS_TEAM_DOMAIN` (`<team>.cloudflareaccess.com`), `ACCESS_AUD`
   (the tag) and `ADMIN_EMAILS` (your email; separate several with commas).

Open `https://playchessbooks-dashboard.<your-subdomain>.workers.dev`, sign in with the code
Access emails you, and the page loads.

Want it at `stats.playchessbooks.site`? Add it as a custom domain on the Worker, add the
same hostname to the Access application, and set `workers_dev` to false.

### 5. Alert emails

You get an email when something new failed, at most this often:

| What | At most one email every |
| --- | --- |
| Failed requests: the API answered HTTP 5xx | 30 minutes |
| Backend errors: a reading that crashed, a server that didn't start | hour |
| Browser errors: a reader's browser sent an error report | hour |
| A daily AI limit was reached | hour |

The check runs every 5 minutes. An email lists the latest lines of each kind, and what happens before
the next one may go out is in the next one. "Website is down" still comes from Google
(docs/deploy.md, "Alerts"): a check from outside Cloudflare also notices when Cloudflare is down.

They go to the first address in `ADMIN_EMAILS`. Nothing is sent until both steps are done:

1. In the Cloudflare dashboard, **Compute > Email Service > Email Routing > Destination addresses**,
   add that address, then open the link Cloudflare emails you. (No domain needs to be set up there,
   and the site's own mail stays as it is.)
2. Add the secret `ALERT_FROM`: `alerts@<your-subdomain>.workers.dev`, with the subdomain from the
   dashboard's own address. Cloudflare lets a Worker send from there to confirmed addresses, for
   free.

To see one arrive, add a line by hand and wait up to 5 minutes:

```sh
npx wrangler d1 execute pcb-dashboard --remote \
  --command "insert into server_events (at, kind, text) values (unixepoch(), 'error', 'A test of the alert emails')"
```

The API's Worker names this one as its `tail_consumers`, so this one must be deployed first.

## Web Analytics

Cloudflare Web Analytics is switched on for playchessbooks.site and adds its script to every
page. The site's Content Security Policy (`frontend/csp.config.ts`) allows it since Dec 19, 2026;
before that, browsers blocked it and "Real visits" stayed near 0.

## Working on it

```sh
npm run typecheck
npm test
npx wrangler dev        # every request answers 403 without Access; see access.ts
```

`supabase/tests/dashboard_stats.test.sql` checks the database function (`supabase/tests/run.sh`).
