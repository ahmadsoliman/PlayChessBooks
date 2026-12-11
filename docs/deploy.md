# Deploying to Cloudflare Pages + Google Cloud Run (+ LlamaParse)

This guide puts PlayChessBooks online with no server to look after:

| Part | Where | Cost for a small private instance |
| --- | --- | --- |
| Frontend (the React app) | Cloudflare Pages | free |
| Backend (FastAPI, ChessQ board model) | Google Cloud Run, one instance at most | free tier covers about 60 hours awake a month |
| Reading the text of a page | LlamaParse API (LlamaIndex Cloud) | `agentic` tier: 10 credits a page, about $0.015 |
| Accounts and libraries | Supabase (already set up) | free tier |
| Image storage | Google Artifact Registry | 0.5 GB free, then about $0.10 per GB a month |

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
export PAGES_PROJECT=playchessbooks            # gives https://playchessbooks.pages.dev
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
  --description="PlayChessBooks backend (private: contains the non-commercial ChessQ model)"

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

Cloud Build builds `backend/Dockerfile` with `FETCH_CHESSQ=1`, which downloads the ChessQ board
model into the image (Cloud Run has no volume for it), and pushes it to the private repository.

Optional but recommended: pin the model's hash. On your Mac, if `backend/models/chessq-nano.onnx`
was downloaded with `scripts.fetch_models`:

```sh
export CHESSQ_SHA256=$(shasum -a 256 backend/models/chessq-nano.onnx | cut -d' ' -f1)
echo "$CHESSQ_SHA256"
```

Then build (3 to 6 minutes; the free tier includes 2,500 build minutes a month):

```sh
gcloud builds submit backend --config deploy/cloudbuild.yaml \
  --substitutions=_REGION="$REGION",_CHESSQ_SHA256="${CHESSQ_SHA256:-}"
```

`backend/.gcloudignore` keeps your local model, virtualenv and tests out of the upload.

> **License:** the ChessQ model is PolyForm Noncommercial 1.0.0. The image is private and the
> instance is for your own non-commercial use; before going public or commercial, revisit this
> (another `BoardReader` can replace ChessQ).

---

## 5. Deploy the backend to Cloud Run

Make your settings file (it is git-ignored) and check it:

```sh
cp deploy/cloudrun.env.example.yaml deploy/cloudrun.env.yaml
open -e deploy/cloudrun.env.yaml
```

- `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`: replace `playchessbooks` with your `PAGES_PROJECT` if
  you picked another name. Add your own domain later if you use one (step 8).
- `LLAMAPARSE_BASE_URL`: `https://api.cloud.eu.llamaindex.ai` if your LlamaIndex account is in
  the EU region.
- `LLAMAPARSE_TIER`: `agentic` (default) follows our transcription prompt (bold moves, figurine
  pieces as letters). `cost_effective` is 3 credits a page instead of 10; try it with the
  benchmark below before switching.
- `LLAMAPARSE_DAILY_CAP` (whole server) and `GEMINI_DAILY_CAP_PER_IP` (each account; it covers
  LlamaParse too) stop runaway costs.

Deploy:

```sh
gcloud run deploy "$SERVICE" \
  --image="${REGION}-docker.pkg.dev/${PROJECT_ID}/playchessbooks/backend:latest" \
  --region="$REGION" \
  --service-account="pcb-backend@${PROJECT_ID}.iam.gserviceaccount.com" \
  --allow-unauthenticated \
  --cpu=1 --memory=2Gi \
  --no-cpu-throttling \
  --min-instances=0 --max-instances=1 \
  --concurrency=40 --timeout=300 \
  --env-vars-file=deploy/cloudrun.env.yaml \
  --set-secrets=LLAMA_CLOUD_API_KEY=llama-cloud-api-key:latest
```

Why these flags:

- `--max-instances=1`: reading jobs live in the server's memory, so every request must reach
  the same instance.
- `--no-cpu-throttling` (instance-based billing): a page is read in the background after
  `POST /extract` answers; without it Cloud Run would freeze the CPU between requests.
  Billing runs while the instance is up, including up to about 15 idle minutes after the last
  request. The free tier (240,000 vCPU-seconds, 450,000 GiB-seconds a month) covers about 60
  hours of that.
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

## 6. Frontend on Cloudflare Pages

### Option A: connected to GitHub (recommended: every push to `main` deploys)

1. <https://dash.cloudflare.com> > **Workers & Pages** > **Create application**. At the bottom,
   choose the link to **Pages** (**Get started** / **Continue to Pages**), then **Import an
   existing Git repository**. (Cloudflare now also offers Workers for new sites; this guide uses
   Pages.)
2. **GitHub** > authorize Cloudflare for `ahmadsoliman/PlayChessBooks` > **Begin setup**.
3. Set up builds and deployments:
   - **Project name:** `playchessbooks` (your `PAGES_PROJECT`; it becomes
     `https://playchessbooks.pages.dev`)
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Root directory (advanced) > Path:** `frontend`
4. **Environment variables** (add each, as plain text; all of them are public values that end
   up in the browser anyway):

   | Name | Value |
   | --- | --- |
   | `NODE_VERSION` | `22` |
   | `VITE_API_BASE` | the `API_URL` from step 5, e.g. `https://playchessbooks-api-abc123-ew.a.run.app` |
   | `VITE_SUPABASE_URL` | `https://zozuecpvrtxhiucodnah.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` key from `.env.example` |
   | `SITE_URL` | `https://playchessbooks.pages.dev` (for link previews) |

   Never set `VITE_FAKE_AUTH` here.
5. **Save and Deploy**. The first build takes 2 to 3 minutes.

Later changes to these variables: project > **Settings** > **Variables and Secrets**, then
**Deployments** > latest > **Retry deployment** (the values are built into the app, so a new
build is needed).

### Option B: upload from your Mac with Wrangler

```sh
cd frontend
npm ci
VITE_API_BASE="$API_URL" \
VITE_SUPABASE_URL=https://zozuecpvrtxhiucodnah.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
SITE_URL="https://${PAGES_PROJECT}.pages.dev" \
npm run build
npx wrangler login
npx wrangler pages project create "$PAGES_PROJECT" --production-branch=main
npx wrangler pages deploy dist --project-name="$PAGES_PROJECT" --branch=main
cd ..
```

### What the build adds for Pages

- `VITE_API_BASE` makes the app call the Cloud Run URL instead of its own `/api/v1`.
- The build writes `dist/_headers`: the same security headers as the Caddy setup
  (Content-Security-Policy with the API's origin in `connect-src`, HSTS, nosniff, referrer and
  permissions policies) and cache rules. Pages applies it automatically.
- Routes like `/library` work on reload: Pages serves `index.html` for unknown paths when the
  site has no `404.html`.

---

## 7. Supabase: allow the new address

<https://supabase.com/dashboard/project/zozuecpvrtxhiucodnah/auth/url-configuration>

- **Site URL:** `https://playchessbooks.pages.dev`
- **Redirect URLs** > **Add URL**, one at a time:
  - `https://playchessbooks.pages.dev/**`
  - `https://*.playchessbooks.pages.dev/**` (preview deployments; optional)
  - keep `http://localhost:5173/**` and `http://localhost:4173/**` for local development

Confirmation and password-reset emails link to `/library` on the address the user signed up
from, so it must be in this list.

Before inviting anyone: **Authentication > Emails > SMTP Settings**: set up your own SMTP
server. Supabase's built-in sender sends only a few emails an hour (see `docs/accounts.md`).

---

## 8. Optional: your own domain

- Cloudflare: Pages project > **Custom domains** > **Set up a custom domain**, e.g.
  `chess.example.com` (easiest when the domain's DNS is on Cloudflare).
- Then add `https://chess.example.com` to `CORS_ORIGINS` in `deploy/cloudrun.env.yaml`
  (`'["https://playchessbooks.pages.dev","https://chess.example.com"]'`) and redeploy the
  backend (step 5's command), set `SITE_URL` in Pages, and add the domain to Supabase's Site URL
  and Redirect URLs (step 7).

---

## 9. Check that it works

1. Open `https://playchessbooks.pages.dev`, sign up, confirm the email, sign in.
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

- **Frontend:** merge to `main`; Pages builds and deploys by itself (option A).
- **Backend:** build and deploy again:

  ```sh
  gcloud builds submit backend --config deploy/cloudbuild.yaml \
    --substitutions=_REGION="$REGION",_CHESSQ_SHA256="${CHESSQ_SHA256:-}"
  # then step 5's `gcloud run deploy` command, unchanged
  ```

- **A setting only:** edit `deploy/cloudrun.env.yaml` and run step 5's deploy command again, or
  change one value: `gcloud run services update "$SERVICE" --region="$REGION"
  --update-env-vars=LLAMAPARSE_TIER=cost_effective`.
- **Fall back to Gemini when LlamaParse fails:** create a `gemini-api-key` secret like in step 3
  (paid tier key), grant `pcb-backend` access, set `LLM_FALLBACK: gemini`, and add
  `--set-secrets=LLAMA_CLOUD_API_KEY=llama-cloud-api-key:latest,GEMINI_API_KEY=gemini-api-key:latest`.

A deploy restarts the instance: a page being read at that moment fails and the user retries.

---

## Troubleshooting

| What you see | Cause and fix |
| --- | --- |
| Browser console: *blocked by CORS policy* | The page's address isn't in `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`. Fix `deploy/cloudrun.env.yaml`, redeploy the backend. |
| Browser console: *violates Content Security Policy ... connect-src* | `VITE_API_BASE` was missing or wrong when Pages built the app. Fix it in Pages settings and retry the deployment. |
| App says *The server answered 404* on import | `VITE_API_BASE` is unset, so the app called Pages instead of Cloud Run. Same fix. |
| *Accounts are not set up on this server* (503) | `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` missing in `deploy/cloudrun.env.yaml`. |
| *The LlamaParse text reader failed* | `gcloud run services logs read ...`: `LlamaParse answered 401` = wrong key (step 3), `402` = out of credits, `429` = too many requests. |
| *The daily limit for AI reading has been reached* | `LLAMAPARSE_DAILY_CAP` or `GEMINI_DAILY_CAP_PER_IP` reached; counts reset at midnight UTC or when the instance restarts. |
| Board read fails on every page | The model isn't in the image: check the build log of step 4 for the download (`gcloud builds list`, then `gcloud builds log <ID>`). |
| `gcloud run deploy` refuses `--allow-unauthenticated` | An organization policy blocks public services (only on Workspace/organization accounts). Use a project outside the organization, or ask its admin. |
| `gcloud builds submit` permission errors | Re-run the `add-iam-policy-binding` command in step 2 and wait a minute. |

## Privacy notes

- Page images go to LlamaIndex for reading. LlamaParse caches parsed files for 48 hours. Say so in
  the privacy policy before going public.
- Uploaded images stay in the Cloud Run instance's memory (`TMP_DIR` is in-memory on Cloud Run)
  and are deleted once read. Lessons and libraries are in Supabase, readable only by their owner.
