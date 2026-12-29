# Deploying to Cloudflare + Google Cloud Run (+ LlamaParse)

This guide puts PlayChessBooks online with no server to look after:

| Part | Where | Cost for a small private instance |
| --- | --- | --- |
| Frontend (the React app) | Cloudflare Workers static assets (or Pages) | free |
| Backend (FastAPI, board model) | Google Cloud Run, one instance at most | free tier covers about 60 hours awake a month |
| Reading the text of a page | LlamaParse API (LlamaIndex Cloud) | `agentic` tier: 10 credits a page, about $0.015 |
| Accounts and libraries | Supabase (already set up) | free tier |
| Image storage | Google Artifact Registry | 0.5 GB free, then about $0.10 per GB a month |

The backend can also run on Cloudflare, with readers' PDFs in R2: [api/README.md](../api/README.md).

Do the steps in order. Each command is meant to be pasted into a terminal on your Mac, in the
repository folder (`cd ~/dev/claude/PlayChessBooks`), on the `main` branch after this guide's PR
is merged.

**Never paste an API key into a chat, an issue or a file in the repository.** The LlamaParse key
only goes into Google Secret Manager (step 3).

---

## 0. What you need

- A Google account with billing turned on (Cloud Run needs a billing account even when the
  free tier covers everything). Create one at <https://console.cloud.google.com/billing>.
- A Cloudflare account (free): <https://dash.cloudflare.com/sign-up>.
- Your LlamaParse API key (<https://cloud.llamaindex.ai> > **API Keys**). If your LlamaIndex
  account was created in the EU region (<https://cloud.eu.llamaindex.ai>), note that: it changes
  one setting in step 5.
- The Google Cloud CLI on your Mac:

  ```sh
  brew install --cask google-cloud-sdk
  gcloud init          # sign in in the browser; you can skip picking a project here
  ```

Pick names now; the guide uses these:

```sh
export PROJECT_ID=playchessbooks-$RANDOM       # must be unique across Google Cloud; write it down
export REGION=europe-west1                     # Belgium: close to Supabase (Ireland), free tier
export SERVICE=playchessbooks-api              # the Cloud Run service
```

If you open a new terminal later, run these `export` lines again (with the same `PROJECT_ID`).

---

## 1. Google Cloud project

```sh
gcloud projects create "$PROJECT_ID" --name="PlayChessBooks"
gcloud config set project "$PROJECT_ID"
gcloud config set run/region "$REGION"

# Link billing: list your billing accounts, then link one.
gcloud billing accounts list
gcloud billing projects link "$PROJECT_ID" --billing-account=XXXXXX-XXXXXX-XXXXXX

gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com
```

**Budget alert (dashboard, 1 minute, recommended):** <https://console.cloud.google.com/billing>
> your billing account > **Budgets & alerts** > **Create budget**: scope this project, amount
**$5**, keep the 50 / 90 / 100% email alerts. Google emails you before anything costs real money.

---

## 2. Image registry and build permissions

```sh
# A private Docker repository for the backend image.
gcloud artifacts repositories create playchessbooks \
  --repository-format=docker --location="$REGION" \
  --description="PlayChessBooks backend"

# Keep only the 3 newest images, so storage stays near the free 0.5 GB.
gcloud artifacts repositories set-cleanup-policies playchessbooks \
  --location="$REGION" --policy=deploy/artifact-cleanup.json --no-dry-run

# Cloud Build runs as the Compute Engine default service account in new projects; give it
# what it needs to build and push the image.
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role=roles/cloudbuild.builds.builder

# The backend runs as its own service account with no roles except reading its secret.
gcloud iam service-accounts create pcb-backend --display-name="PlayChessBooks backend"
```

---

## 3. The LlamaParse key in Secret Manager

`read -s` keeps the key off the screen and out of your shell history:

```sh
read -rs LLAMA_KEY        # paste the key, press Enter (nothing is shown)
printf %s "$LLAMA_KEY" | gcloud secrets create llama-cloud-api-key \
  --replication-policy=automatic --data-file=-
unset LLAMA_KEY

gcloud secrets add-iam-policy-binding llama-cloud-api-key \
  --member="serviceAccount:pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role=roles/secretmanager.secretAccessor
```

To replace the key later: `read -rs LLAMA_KEY && printf %s "$LLAMA_KEY" | gcloud secrets
versions add llama-cloud-api-key --data-file=- && unset LLAMA_KEY`, then redeploy (step 5) so a
new instance reads it.

---

## 4. Build the backend image

Cloud Build builds `backend/Dockerfile` with `FETCH_BOARD_MODEL=1`, which downloads the
chessimg2pos board model (MIT) from its GitHub release into the image (Cloud Run has no volume
for it) and checks it against the SHA-256 pinned in `scripts/fetch_models.py`, then pushes the
image to the repository.

Build (3 to 6 minutes; the free tier includes 2,500 build minutes a month):

```sh
gcloud builds submit backend --config deploy/cloudbuild.yaml \
  --substitutions=_REGION="$REGION"
```

`backend/.gcloudignore` keeps your local model, virtualenv and tests out of the upload.

---

## 5. Deploy the backend to Cloud Run

Make your settings file (it is git-ignored) and check it:

```sh
cp deploy/cloudrun.env.example.yaml deploy/cloudrun.env.yaml
open -e deploy/cloudrun.env.yaml
```

- `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`: put in your site's address from step 6
  (`https://playchessbooks.<your-subdomain>.workers.dev`). If you don't know it yet, deploy
  now and fix this afterwards with step 5's command. Add your own domain later (step 8).
- `LLAMAPARSE_BASE_URL`: `https://api.cloud.eu.llamaindex.ai` if your LlamaIndex account is in
  the EU region.
- `LLAMAPARSE_TIER`: `agentic` (default) follows our transcription prompt (bold moves, figurine
  pieces as letters). `cost_effective` is 3 credits a page instead of 10; try it with the
  benchmark below before switching.
- Daily limits on paid reads live in Supabase (`private.limits`: 40 per account, 300
  LlamaParse pages and 2000 Gemini calls for the app), so restarts don't reset them; see
  [security.md](security.md). `LLAMAPARSE_DAILY_CAP` is an extra ceiling per server process.

Deploy:

```sh
gcloud run deploy "$SERVICE" \
  --image="${REGION}-docker.pkg.dev/${PROJECT_ID}/playchessbooks/backend:latest" \
  --region="$REGION" \
  --service-account="pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com" \
  --allow-unauthenticated \
  --cpu=1 --memory=2Gi \
  --cpu-throttling \
  --min-instances=0 --max-instances=1 \
  --concurrency=40 --timeout=300 \
  --env-vars-file=deploy/cloudrun.env.yaml \
  --set-secrets=LLAMA_CLOUD_API_KEY=llama-cloud-api-key:latest
```

Why these flags:

- `--max-instances=1`: reading jobs live in the server's memory, so every request must reach
  the same instance.
- `--cpu-throttling` (request-based billing): only the seconds in which a request is open are
  billed, not the up to 15 idle minutes after the last one. The free tier (180,000
  vCPU-seconds, 360,000 GiB-seconds and 2 million requests a month) covers about 50 hours of
  open requests. Between requests the CPU is taken away. A page is read in the background after
  `POST /extract` answers, so `GET /jobs/{id}` stays open while the page is read; that open
  request keeps the reading going, also for an app from an older release that is still open. If
  nobody is waiting (a closed tab, a phone with its screen off), the reading stands still and
  goes on with the next request.
- `--min-instances=0`: nothing runs, and nothing is billed, when nobody uses the app. The first
  request after a pause waits a few seconds for the instance to start.
- `--allow-unauthenticated`: the browser calls the API directly. The API itself still refuses
  page reads without a signed-in Supabase user (`AUTH_REQUIRED=true`).

Check it (the URL ends in `.run.app`):

```sh
export API_URL=$(gcloud run services describe "$SERVICE" --region="$REGION" --format='value(status.url)')
echo "$API_URL"
curl -s "$API_URL/api/v1/health"          # {"status":"ok","version":"0.1.0"}
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$API_URL/api/v1/board"   # 401: needs sign-in
```

---

## 6. Frontend on Cloudflare (Workers static assets)

Cloudflare's Git integration now deploys new sites as a **Worker with static assets** (built
with `npm run build`, deployed with `npx wrangler deploy`). The settings are in
`frontend/wrangler.jsonc` (the `dist/` folder, and `index.html` for app routes like `/library`).
The Worker's only code, `frontend/src/worker/site.ts`, runs when an address has no file. The
site's address is `https://playchessbooks.<your-subdomain>.workers.dev`; your subdomain is shown
under **Workers & Pages** > **Account details** (right side).

### Option A: connected to GitHub (recommended: every push to `main` deploys)

1. <https://dash.cloudflare.com> > **Workers & Pages** > **Create application** > **Import a
   repository** (Continue with GitHub) > authorize Cloudflare for `ahmadsoliman/PlayChessBooks`.
2. Set up your application:
   - **Project name:** `playchessbooks`. It must match `"name"` in `frontend/wrangler.jsonc`;
     if you pick another name, change that line too.
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Non-production branch deploy command:** `npx wrangler versions upload` (the default)
   - **Advanced settings > Path (root directory):** `frontend`
   - **Advanced settings > Build variables** (these go into the app at build time, so they must
     be *build* variables, not the Worker's runtime variables):

     | Name | Value |
     | --- | --- |
     | `NODE_VERSION` | `22` |
     | `VITE_API_BASE` | your Cloud Run URL from step 5, e.g. `https://playchessbooks-api-503979440856.europe-west1.run.app` |
     | `VITE_SUPABASE_URL` | `https://zozuecpvrtxhiucodnah.supabase.co` |
     | `VITE_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` key from `.env.example` |
     | `SITE_URL` | `https://playchessbooks.site` (link previews; the workers.dev address if you have no domain) |

     Never set `VITE_FAKE_AUTH` here.
3. **Deploy**. The first build takes 2 to 3 minutes.

If you already created the project and the build failed with `WorkerResource.getWorkerResult:
response missing default_environment.script`, the deploy step ran before
`frontend/wrangler.jsonc` existed. Check the settings above under the Worker > **Settings** >
**Build** (root directory `frontend`, deploy command `npx wrangler deploy`, build variables),
then **Deployments** > **Retry build** (or push a commit).

Later changes to build variables: Worker > **Settings** > **Build** > **Variables and secrets**,
then retry the latest build (the values are built into the app, so a new build is needed).

### Option B: upload from your Mac with Wrangler

```sh
cd frontend
npm ci
VITE_API_BASE="$API_URL" \
VITE_SUPABASE_URL=https://zozuecpvrtxhiucodnah.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
SITE_URL="https://playchessbooks.site" \
npm run build
npx wrangler login
npx wrangler deploy
cd ..
```

### What the build adds

- `VITE_API_BASE` makes the app call the Cloud Run URL instead of its own `/api/v1`.
- The build writes `dist/_headers`: the same security headers as the Caddy setup
  (Content-Security-Policy with the API's origin in `connect-src`, HSTS, nosniff, referrer and
  permissions policies) and cache rules. Cloudflare applies it to the static assets.
- `not_found_handling: "single-page-application"` in `wrangler.jsonc` makes routes like
  `/library` work on reload.
- A missing script file (`/assets/...`, `/engine/...`, `/pdfjs/...`) is answered with 404 and
  `no-store`, not with `index.html`: for some seconds during a release a browser can ask for a new
  file that isn't there yet, and it would keep the wrong answer for a year.

### Classic Cloudflare Pages instead

If your dashboard still offers **Pages** (Create application > the Pages link > Import an
existing Git repository), the same build works there: root directory `frontend`, build command
`npm run build`, output directory `dist`, the same variables, and the address is
`https://playchessbooks.pages.dev`. Pages serves `index.html` for app routes by itself.

---

## 7. Supabase: allow the new address

<https://supabase.com/dashboard/project/zozuecpvrtxhiucodnah/auth/url-configuration>

- **Site URL:** your site's address, `https://playchessbooks.site` (or
  `https://playchessbooks.<your-subdomain>.workers.dev` without a domain)
- **Redirect URLs** > **Add URL**, one at a time:
  - `https://playchessbooks.site/**`
  - `https://playchessbooks.<your-subdomain>.workers.dev/**` (while that address is on)
  - `https://*-playchessbooks.<your-subdomain>.workers.dev/**` (preview versions; optional)
  - keep `http://localhost:5173/**` and `http://localhost:4173/**` for local development

Confirmation emails link to `/library` and password-reset emails to `/reset-password` on the
address the user asked from, so it must be in this list (the `/**` entries cover both). Also paste
the email templates from `supabase/templates`, so email links work in any browser.

Before inviting anyone: **Authentication > Emails > SMTP Settings**: set up your own SMTP
server. Supabase's built-in sender sends only a few emails an hour (see `docs/accounts.md`).

---

## 8. Your own domain (playchessbooks.site)

The site runs on `https://playchessbooks.site`; `www.playchessbooks.site` redirects to it. The
domain's DNS must be on Cloudflare (same account as the Worker). The app builds every link
from the address it is opened on, and its Content-Security-Policy only names `'self'`, the
API and Supabase, so no app code changes with the domain. These settings do:

1. **Worker domain.** `frontend/wrangler.jsonc` lists `playchessbooks.site` as a Custom Domain,
   so every deploy keeps it. Add it once in the dashboard too, before the first deploy with it:
   the Worker > **Settings** > **Domains & Routes** > **Add** > **Custom domain** >
   `playchessbooks.site`. Cloudflare creates the DNS record and certificate. If **DNS** >
   **Records** already has an `A`, `AAAA` or `CNAME` record named `playchessbooks.site` (e.g. a
   parking page from the registrar), delete it first. `workers_dev: true` in the same file
   keeps the workers.dev address working; set it and `preview_urls` to `false` later to serve
   only the domain (then also remove it from CORS and Supabase below).
2. **www redirect.** The `www` name needs a proxied DNS record so the request reaches
   Cloudflare, then a Redirect Rule:
   - **DNS** > **Records** > **Add record**: type `AAAA`, name `www`, IPv6 address `100::`,
     **Proxied** (orange cloud). `100::` is a placeholder; Cloudflare answers before it.
   - **Rules** > **Overview** > **Create rule** > **Redirect Rule** (or start from the template
     *Redirect from WWW to root*):
     - When incoming requests match: *Wildcard pattern*, request URL `https://www.*`
     - Then: URL redirect, target URL `https://${1}`, status code `301`,
       *Preserve query string* on.
   - **SSL/TLS** > **Edge Certificates**: *Always Use HTTPS* on, so `http://` addresses go to
     `https://` first.
   - Check: `curl -sI https://www.playchessbooks.site/library?x=1` shows `301` and
     `location: https://playchessbooks.site/library?x=1`.
3. **Build variable.** Worker > **Settings** > **Build** > **Variables and secrets**:
   `SITE_URL` = `https://playchessbooks.site`, then retry the latest build.
4. **Backend CORS.** In `deploy/cloudrun.env.yaml` (on your Mac):
   `CORS_ORIGINS: '["https://playchessbooks.site","https://playchessbooks.<your-subdomain>.workers.dev"]'`,
   then redeploy with step 5's command, or change only that variable:

   ```sh
   gcloud run services update playchessbooks-api --region europe-west1 \
     --update-env-vars '^|^CORS_ORIGINS=["https://playchessbooks.site","https://playchessbooks.<your-subdomain>.workers.dev"]'
   ```

   (`^|^` makes `|` the list separator, so the commas inside the value stay.)
5. **Supabase** (step 7): Site URL `https://playchessbooks.site`, and add
   `https://playchessbooks.site/**` to Redirect URLs. Keep the workers.dev entry while that
   address is on. Email from the domain: [accounts.md](accounts.md#email-from-your-domain).
6. **Turnstile**, if it is on (docs/security.md): Cloudflare > **Turnstile** > the widget >
   **Hostnames**: add `playchessbooks.site`. Without it the sign-up check fails on the domain.
7. **Uptime alert**, if you ran `deploy/monitoring.sh`: the check keeps its old host. Google
   Cloud console > **Monitoring** > **Uptime checks** > *PlayChessBooks website* > **Edit** >
   host name `playchessbooks.site` (or delete the check and run the script again with
   `SITE_HOST=playchessbooks.site`).

---

## 9. Check that it works

1. Open your site's address, sign up, confirm the email, sign in.
2. Import a photo of a book page. The first read after a pause can take 10 to 20 s longer while
   Cloud Run starts. A LlamaParse page takes roughly 5 to 30 s.
3. Backend logs:

   ```sh
   gcloud run services logs read "$SERVICE" --region="$REGION" --limit=50
   ```

   Each read logs one JSON line with `"source": "llamaparse"`.
4. LlamaParse usage: <https://cloud.llamaindex.ai> > **Usage** / **Billing**.

Optional: measure LlamaParse on the private test pages before trusting it. On your Mac, from
`backend/` (this sends the 5 pages to LlamaParse, about 50 credits):

```sh
read -rs LLAMA_CLOUD_API_KEY && export LLAMA_CLOUD_API_KEY
uv run python -m scripts.bench_pages ../fixtures-private/pages --reader llamaparse
unset LLAMA_CLOUD_API_KEY
```

---

## 10. Updating

- **Frontend:** merge to `main`; Cloudflare builds and deploys by itself (option A).
- **Backend:** once the one-time setup in [Automatic backend deploys](#automatic-backend-deploys)
  is done, every push to `main` that changes `backend/` deploys by itself. To deploy by hand
  (or before that setup), build and deploy again:

  ```sh
  gcloud builds submit backend --config deploy/cloudbuild.yaml \
    --substitutions=_REGION="$REGION"
  # then step 5's `gcloud run deploy` command, unchanged
  ```

- **A setting only:** edit `deploy/cloudrun.env.yaml` and run step 5's deploy command again, or
  change one value: `gcloud run services update "$SERVICE" --region="$REGION"
  --update-env-vars=LLAMAPARSE_TIER=cost_effective`.
- **Gemini as a second reader (recommended):** when LlamaParse fails (an error, a timeout, no
  credits) or its reading has moves that can't be played, the page is read again with Gemini
  3.1 Flash-Lite (about $0.001 a page). When neither reading is clean, the two are combined move by
  move: where they differ, the version that python-chess can play wins
  (`backend/app/notation/merge.py`). With `TEXT_CROSS_CHECK=true` (the default) Gemini also
  reads every page LlamaParse read cleanly, and its moves replace LlamaParse's where they
  differ and the page still reads as well: LlamaParse gets the bold (the main line) right,
  Gemini the pieces, and a misread piece that is still a legal move gives no other sign.
  Set it to `false` to call Gemini only when LlamaParse fails. Use a key from a Google Cloud project with **billing on**
  (paid tier): on the free tier Google may use the page images to improve its products, and
  book pages are copyrighted. One-time setup:

  ```sh
  read -rs GEMINI_KEY       # paste the key, press Enter (nothing is shown)
  printf %s "$GEMINI_KEY" | gcloud secrets create gemini-api-key \
    --replication-policy=automatic --data-file=-
  unset GEMINI_KEY
  gcloud secrets add-iam-policy-binding gemini-api-key \
    --member="serviceAccount:pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com" \
    --role=roles/secretmanager.secretAccessor
  gcloud run services update "$SERVICE" --region="$REGION" \
    --update-secrets=GEMINI_API_KEY=gemini-api-key:latest \
    --update-env-vars=LLM_FALLBACK=gemini,GEMINI_MODEL=gemini-3.1-flash-lite
  ```

  Also set `LLM_FALLBACK: gemini` in `deploy/cloudrun.env.yaml` and add
  `,GEMINI_API_KEY=gemini-api-key:latest` to step 5's `--set-secrets`, so a full redeploy keeps
  it. The logs then show `"source": "llamaparse+gemini"` (combined) or `"gemini"` for pages
  that needed it. Locally, put `GEMINI_API_KEY=...` in `backend/.env` (git-ignored).

- **Gemini as the main reader** (production since 2026-12-15): `TEXT_READER=gemini`,
  `GEMINI_MODEL=gemini-3.8-flash`, `GEMINI_THINKING_LEVEL=low` (3.8 Flash refuses `minimal`),
  `LLM_FALLBACK=llamaparse` with `LLAMAPARSE_TIER=cost_effective` so LlamaParse reads a page
  only when Gemini fails, and `TEXT_CROSS_CHECK=false`. On 8 real test pages it read every
  lesson right in 4 of 4 runs at about $2.70 per 1,000 pages; LlamaParse agentic with the Gemini
  check got 6 to 7. The coach can use the same model: `COACH_MODEL=gemini-3.8-flash`,
  `COACH_MAX_OUTPUT_TOKENS=1500` (thinking counts toward it).

  ```sh
  gcloud run services update "$SERVICE" --region="$REGION" \
    --update-env-vars=TEXT_READER=gemini,GEMINI_MODEL=gemini-3.8-flash,GEMINI_THINKING_LEVEL=low,LLM_FALLBACK=llamaparse,LLAMAPARSE_TIER=cost_effective,TEXT_CROSS_CHECK=false,COACH_MODEL=gemini-3.8-flash,COACH_MAX_OUTPUT_TOKENS=1500
  ```

  Back to LlamaParse: `--update-env-vars=TEXT_READER=llamaparse,LLM_FALLBACK=gemini,LLAMAPARSE_TIER=agentic,TEXT_CROSS_CHECK=true`.

- **Google Cloud OCR as the main reader** (optional, `TEXT_READER=google`,
  `backend/app/providers/google_ocr.py`): Document AI's Enterprise OCR with bold detection
  (`GOOGLE_OCR_MODE=docai`, the default and what production uses, about $7.50 per 1,000
  pages) or Cloud Vision (`GOOGLE_OCR_MODE=vision`, about $1.50 per 1,000 pages, no bold: the
  main line is found from the move numbers). Neither reads figurines: the reader marks the gap a dropped piece icon leaves
  as an unknown piece, and the notation parser picks the piece that can make the move. Both keep no copy of the page and bill this Google Cloud project; the
  backend signs in as its own service account, so there is no key. Gemini still cross-checks
  the moves when `LLM_FALLBACK=gemini`. Paid reads count as `google_ocr` in `take_paid_read`
  (app-wide limit `google_ocr_per_day` in `private.limits`, from the billing migration).
  One-time setup:

  ```sh
  gcloud services enable documentai.googleapis.com vision.googleapis.com
  # A Document AI OCR processor in the EU; note the id at the end of "name" in the answer.
  curl -s -X POST "https://eu-documentai.googleapis.com/v1/projects/${PROJECT_ID}/locations/eu/processors" \
    -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    -H "x-goog-user-project: ${PROJECT_ID}" -H "Content-Type: application/json" \
    -d '{"type":"OCR_PROCESSOR","displayName":"playchessbooks-ocr"}'
  for role in roles/documentai.apiUser roles/serviceusage.serviceUsageConsumer; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" --role="$role" \
      --member="serviceAccount:pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com"
  done
  gcloud run services update "$SERVICE" --region="$REGION" \
    --update-env-vars=TEXT_READER=google,GOOGLE_OCR_MODE=docai,GOOGLE_OCR_PROJECT=${PROJECT_ID},GOOGLE_OCR_LOCATION=eu,GOOGLE_OCR_PROCESSOR=<processor id>
  ```

  Compare it with LlamaParse on the private pages first (from `backend/`, signed in with
  `gcloud`; about 30 pages, inside Google's 1,000 free pages a month):
  `GOOGLE_OCR_PROJECT=... GOOGLE_OCR_PROCESSOR=... uv run python -m scripts.bench_pages
  ../fixtures-private/pages --reader google_docai --save /tmp/google-out`. `/privacy` and
  `/about` name Google Document AI; change them if you pick another reader.
- **AI coach** (optional, [ai-coach.md](ai-coach.md)): uses the same `GEMINI_API_KEY` (paid
  tier). Apply the migration `supabase/migrations/20261214120000_coach_limits.sql` first
  (Supabase SQL editor or `supabase db push`), then turn it on:

  ```sh
  gcloud run services update "$SERVICE" --region="$REGION" \
    --update-env-vars=COACH_ENABLED=true,COACH_MODEL=gemini-3.1-flash-lite
  ```

  Also set `COACH_ENABLED: "true"` in `deploy/cloudrun.env.yaml` so a full redeploy keeps it.
  Other settings: `COACH_RATE_LIMIT` (default `6/minute`), `COACH_MAX_OUTPUT_TOKENS` (600),
  `COACH_TEMPERATURE` (0.2). The daily limits live in `private.limits` (docs/security.md).

A deploy restarts the instance: a page being read at that moment fails and the user retries.

---

## Going back to instance-based billing

If page readings stop half way or time out after the change to request-based billing, switch the
running service back. It takes about a minute, and the current code works either way:

```sh
gcloud run services update playchessbooks-api --region=europe-west1 --no-cpu-throttling
```

Or in the console: **Cloud Run** > **playchessbooks-api** > **Edit & deploy new revision** >
**Billing** > **Instance-based**. Then change `--cpu-throttling` to `--no-cpu-throttling` in
`.github/workflows/deploy-backend.yml` too, or the next backend deploy switches it on again.
**Do this before going back to a backend from before this change**: that one needs
instance-based billing.

---

## Automatic backend deploys (GitHub Actions)

`.github/workflows/deploy-backend.yml` runs on every push to `main` that changes `backend/`
(and from **Actions** > **Deploy backend** > **Run workflow**). It runs the backend tests,
builds the image with the board model inside, pushes it to the registry, points the
Cloud Run service at it, sets request-based billing (`--cpu-throttling`, step 5) and checks
`/api/v1/health`. Other settings, secrets and scaling flags stay as step 5 set them, so `deploy/cloudrun.env.yaml` stays on your
Mac and settings changes are still made with step 5's command.

GitHub signs in to Google with **Workload Identity Federation**: Google trusts GitHub's
short-lived token for this repository's `main` branch only. There is no key to copy or store.

Until the repository variables below are set, the workflow skips itself.

### One-time setup (5 minutes, on your Mac)

```sh
export PROJECT_ID=playchessbooks-20199
export REGION=europe-west1
export SERVICE=playchessbooks-api
gcloud config set project "$PROJECT_ID"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com

# 1. The account GitHub deploys as. It can push images and update this one service, nothing else.
gcloud iam service-accounts create pcb-deployer --display-name="PlayChessBooks GitHub deploys"
DEPLOYER="pcb-deployer@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud artifacts repositories add-iam-policy-binding playchessbooks --location="$REGION" \
  --member="serviceAccount:$DEPLOYER" --role=roles/artifactregistry.writer
gcloud run services add-iam-policy-binding "$SERVICE" --region="$REGION" \
  --member="serviceAccount:$DEPLOYER" --role=roles/run.developer
# A new revision runs as pcb-backend, so the deployer must be allowed to "act as" it.
gcloud iam service-accounts add-iam-policy-binding "pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com" \
  --member="serviceAccount:$DEPLOYER" --role=roles/iam.serviceAccountUser

# 2. Trust GitHub: only this repository (by its fixed id, 1490143751) and only its main branch.
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers create-oidc playchessbooks \
  --location=global --workload-identity-pool=github \
  --display-name="PlayChessBooks repo" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository_id=='1490143751' && assertion.ref=='refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository_id/1490143751"

# 3. Print the values for GitHub.
echo "GCP_PROJECT_ID                 = $PROJECT_ID"
echo "GCP_WORKLOAD_IDENTITY_PROVIDER = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/playchessbooks"
echo "GCP_DEPLOY_SERVICE_ACCOUNT     = $DEPLOYER"
```

Then on GitHub: <https://github.com/ahmadsoliman/PlayChessBooks/settings/variables/actions>
> **Variables** tab > **New repository variable**, once for each line printed above (name on
the left, value on the right). These are not secrets: none of them lets anyone in without
GitHub's signed token for `main`. (An older `CHESSQ_SHA256` variable is no longer used and can
be deleted.)

Try it: **Actions** > **Deploy backend** > **Run workflow** (branch `main`). It takes about
5 minutes. The workflow's last step prints `{"status":"ok",...}`.

If a step fails:

| Step | Cause and fix |
| --- | --- |
| *auth*: `Permission 'iam.serviceAccounts.getAccessToken' denied` | The `workloadIdentityUser` binding is missing or still propagating. Re-run its command, wait 5 minutes, re-run the job. |
| *auth*: `The given credential is rejected by the attribute condition` | The run was not on `main` (only `main` may deploy). |
| *Push*: `denied: Permission "artifactregistry.repositories.uploadArtifacts"` | Re-run the `artifacts repositories add-iam-policy-binding` command. |
| *Deploy*: `iam.serviceaccounts.actAs` | Re-run the `service-accounts add-iam-policy-binding ... serviceAccountUser` command. |

---

## Alerts

`deploy/monitoring.sh` sets up email alerts in Google Cloud Monitoring. Run it once on your Mac:

```sh
ALERT_EMAIL=you@example.com SITE_HOST=playchessbooks.site ./deploy/monitoring.sh
```

It is safe to run again. You get an email when:

| Alert | What it means |
| --- | --- |
| Website is down | The uptime check on the website failed from several regions (checked every 15 minutes). |
| API server errors | The backend answered HTTP 5xx. At most one email every 30 minutes. |
| Backend errors | The backend logged an error: a reading that crashed, a failed request to LlamaParse or Gemini. |
| Browser errors | A browser sent an error report (`POST /api/v1/client-errors`, lib/errorReport.ts). |
| Daily AI-reading limit reached | Someone used up a daily limit. If it is often you, raise it in `private.limits` (docs/security.md). |

The log alerts send at most one email an hour each. To see what happened, open
[Logs Explorer](https://console.cloud.google.com/logs/query) and search, for example,
`textPayload:"CLIENT_ERROR"`. A browser report holds the error message, its stack, the page's
path without its query string, and the release (the commit the website was built from); it
holds no account and no lesson content. Reports are limited to 30 an hour per IP address and
600 an hour in total.

For charts of the same numbers (and accounts, revenue and visitors), see the private metrics
dashboard in [dashboard/README.md](../dashboard/README.md).

The backend's `/api/v1/health` is not checked by default. Cloud Run bills the instance while it
runs, and checks every 15 minutes would keep it running all day. Add `API_UPTIME=1` to the
command if you want that check anyway. The *Deploy backend* workflow already checks the health
after each deploy.

## Database backups

The Supabase project is on the **free plan**, which keeps no backups you can download. The
plan is to move to a paid plan, whose daily backups cover this, so the *Back up database*
workflow (`.github/workflows/backup-db.yml`) is **off**: its daily schedule is commented out
and it runs only when started by hand. To turn it on, uncomment the `schedule:` lines and do
the setup below. When on, it dumps the database every day at 02:17 UTC into a private Cloud
Storage bucket. It saves the accounts (`auth`), the library
(`public`) and the limits (`private`). The PDFs that users keep are files in Supabase Storage,
not in the database, so they are not in the dump.

The bucket keeps each backup for 30 days. GitHub signs in as `pcb-backup`, which can only add
files to this bucket: it can't read, replace or delete a backup, so a leaked token can't wipe
them.

### One-time setup (5 minutes, on your Mac)

This reuses the GitHub trust from "Automatic backend deploys" above, so do that first.

```sh
export PROJECT_ID=playchessbooks-20199
gcloud config set project "$PROJECT_ID"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
BUCKET="${PROJECT_ID}-db-backups"

# 1. A private bucket in the EU. Backups are deleted after 30 days.
gcloud storage buckets create "gs://$BUCKET" --location=europe-west1 \
  --uniform-bucket-level-access --public-access-prevention
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > /tmp/lifecycle.json
gcloud storage buckets update "gs://$BUCKET" --lifecycle-file=/tmp/lifecycle.json

# 2. The account GitHub backs up as: it may only add files to this bucket.
gcloud iam service-accounts create pcb-backup --display-name="PlayChessBooks DB backups"
BACKUP="pcb-backup@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$BACKUP" --role=roles/storage.objectCreator
gcloud iam service-accounts add-iam-policy-binding "$BACKUP" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository_id/1490143751"

# 3. The values for GitHub.
echo "GCP_BACKUP_SERVICE_ACCOUNT = $BACKUP"
echo "GCP_BACKUP_BUCKET          = $BUCKET"
```

Then on GitHub, <https://github.com/ahmadsoliman/PlayChessBooks/settings/variables/actions>:

1. **Variables** tab: add `GCP_BACKUP_SERVICE_ACCOUNT` and `GCP_BACKUP_BUCKET` with the values
   printed above. `GCP_PROJECT_ID` and `GCP_WORKLOAD_IDENTITY_PROVIDER` are already there.
2. **Secrets** tab: add `SUPABASE_DB_URL`. In the Supabase dashboard, click **Connect**, pick
   **Session pooler** (GitHub's machines have no IPv6, so the direct address doesn't work from
   there), copy the URI and put the database password in it. If you don't know the password,
   reset it under **Project Settings > Database**; the app doesn't use it.

Try it: **Actions** > **Back up database** > **Run workflow**. It takes about 2 minutes and
ends with `Saved gs://.../YYYY/MM/....dump`.

### Restoring

Download a backup and restore it into a Postgres database, for example a new Supabase project
(its SQL editor shows the connection string under **Connect**):

```sh
gcloud storage ls "gs://${PROJECT_ID}-db-backups/**"
gcloud storage cp "gs://${PROJECT_ID}-db-backups/2026/12/<file>.dump" backup.dump
pg_restore --list backup.dump | head                       # what is in it
pg_restore --no-owner --no-privileges --data-only --schema=public \
  --dbname "$TARGET_DB_URL" backup.dump                    # e.g. only the library tables
```

Restoring into the live project overwrites newer data, so restore into a new project first and
copy over only what you need. The table definitions come from `supabase/migrations`, so a new
project gets them by applying the migrations before the data.

| Step | Cause and fix |
| --- | --- |
| *Dump*: `password authentication failed` | The password in `SUPABASE_DB_URL` is wrong, or it is the direct address. Copy the Session pooler URI again. |
| *Dump*: `server version mismatch` | Supabase moved to a newer Postgres. Change `postgresql-client-17` and the `17` paths in the workflow. |
| *Upload*: `does not have storage.objects.create` | Re-run the `buckets add-iam-policy-binding` command. |


## Troubleshooting

| What you see | Cause and fix |
| --- | --- |
| Browser console: *blocked by CORS policy* | The page's address isn't in `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`. Fix `deploy/cloudrun.env.yaml`, redeploy the backend. |
| Browser console: *violates Content Security Policy ... connect-src* | `VITE_API_BASE` was missing or wrong when Cloudflare built the app. Fix the build variable and retry the build. |
| App says *The server answered 404* on import | `VITE_API_BASE` is unset, so the app called Cloudflare instead of Cloud Run. Same fix. |
| *Accounts are not set up on this server* (503) | `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` missing in `deploy/cloudrun.env.yaml`. |
| *The LlamaParse text reader failed* | `gcloud run services logs read ...`: `LlamaParse answered 401` = wrong key (step 3), `402` = out of credits, `429` = too many requests. |
| *The daily limit for AI reading has been reached* | A limit in `private.limits` (per account or per reader) or `LLAMAPARSE_DAILY_CAP` was reached; counts start again at midnight UTC. `select * from private.paid_reads_by_reader where day = current_date;` shows today's use. |
| *AI reading can't be checked right now* | The backend couldn't reach Supabase to count a paid read (`take_paid_read`), so it refused to spend money. Check the Supabase project is up. |
| Board read fails on every page | The model isn't in the image: check the build log of step 4 for the download (`gcloud builds list`, then `gcloud builds log <ID>`). |
| `gcloud run deploy` refuses `--allow-unauthenticated` | An organization policy blocks public services (only on Workspace/organization accounts). Use a project outside the organization, or ask its admin. |
| `gcloud builds submit` permission errors | Re-run the `add-iam-policy-binding` command in step 2 and wait a minute. |

## Privacy notes

- Page images go to LlamaIndex for reading; the backend deletes each parse job as soon as it is
  read. The app's `/privacy` page says so.
- Uploaded images stay in the Cloud Run instance's memory (`TMP_DIR` is in-memory on Cloud Run)
  and are deleted once read. Lessons and libraries are in Supabase, readable only by their owner.
