# The API on Cloudflare

One Worker, `playchessbooks-api`, at `api.playchessbooks.site`:

| Address | What answers |
| --- | --- |
| `/api/v1/*` | The Python backend (`backend/`), in one Cloudflare Container |
| `/files/v1/books` | Readers' kept PDFs, in the private R2 bucket `playchessbooks-book-files` |
| `/files/v1/library/<book>` | The site's free books, for signed-in readers: lessons, text, borders and the scan |

Sign-in, the library and the billing data stay in Supabase. Nothing in Supabase changes.

**Nothing here is live until the steps below are done.** Merging this folder deploys nothing, and
the website keeps using Cloud Run and Supabase Storage until its two build variables are set
(step 7).

## How it works

- **One container.** Page readings live in the backend's memory, so every request goes to the
  same container: Cloudflare's `standard-1` type (½ vCPU, 4 GiB), in the EU. To change the size,
  change `SIZE` in `src/server.ts` and deploy; the next one up is `standard-2` (1 vCPU, 6 GiB).
  It starts with the first request
  and stops 5 minutes after the last one. A health check and a browser's preflight request are
  answered by the Worker and never start it.
- **A start takes 10 to 20 seconds**, nearly all of it Cloudflare's: it has to get the image to a
  machine and run it; the backend itself is ready about 2 seconds later (measured on December 29,
  2026, with an image of 480 MB, compressed; it is 340 MB now). So the app asks for the start early, with
  `GET /api/v1/health?wake=1`, when a signed-in reader opens a book, picks or draws a border, or
  goes to add a photo (`frontend/src/lib/wake.ts`). The Worker answers at once and starts the
  container meanwhile, and the backend loads its board model as soon as it is up
  (`PRELOAD_BOARD_MODEL`). `BACKEND_STARTED ms=` in the log is the time of each start. A smaller
  image should start sooner; CI prints its size and what fills it.
- **A deploy or a changed secret** replaces the container at the next request. A page that is
  being read then is lost and the app sends it again, as with a Cloud Run deploy.
- **Book files.** The Worker checks the reader's Supabase token and takes the folder from it, so a
  reader reaches only their own files. The limits are those of the Supabase bucket: PDF, 50 MB, 10
  files. With `LEGACY_FILES` on, a file that isn't in R2 yet is read from Supabase, and a deleted
  file is deleted in both.
- **Free books.** The lessons and texts are part of the Worker (`library/`, made by
  `backend/scripts/build_free_books.py`). The scans are in the same bucket, under `library/`. Every
  5 minutes the Worker looks whether one is missing and fetches it from its source; R2 refuses it
  unless its SHA-256 is the one in the book's file. The log says `LIBRARY_SCAN … is kept`, or why
  not. Until then the app says that the PDF isn't there yet. Nothing here is answered without a
  signed-in reader's token.

## Going live

There is no downtime: both servers and both file stores work side by side until step 8.

### 1. The plan and R2 (only you can do this)

In the Cloudflare dashboard, turn on **Workers Paid** ($5 a month) under *Workers & Pages > Plans*,
and **R2** under *R2 Object Storage*. R2 has its own free amount (10 GB) and asks for a card.

### 2. The bucket

```sh
cd api && npm ci
npx wrangler r2 bucket create playchessbooks-book-files --jurisdiction eu
```

`--jurisdiction eu` can't be added later. Leave the bucket private. A deploy fails while the bucket
doesn't exist. To run the backend without it, take `r2_buckets` out of `wrangler.jsonc`; `/files` then
answers 503.

### 3. Deploys from GitHub

*Workers & Pages > Create > Import a repository*, then this repository, with:

| Setting | Value |
| --- | --- |
| Name | `playchessbooks-api` |
| Production branch | `main` |
| Builds for non-production branches | off |
| Root directory | `/` |
| Build command | `npm ci --prefix api` |
| Deploy command | `npm run deploy --prefix api` |
| Watch paths | `api/*`, `backend/*` |

Cloudflare builds the Docker image itself. The first build also creates the address
`api.playchessbooks.site`. (From a Mac with Docker running: `cd api && npm run deploy`.)

### 4. Keys and settings

Add the keys as secrets (*Settings > Variables and Secrets*, type *Secret*, or
`npx wrangler secret put NAME`): `GEMINI_API_KEY`, `LLAMA_CLOUD_API_KEY`, `PADDLE_API_KEY`, and
`METRICS_TOKEN` if Cloud Run has one. They are the ones in Google Secret Manager.

Then compare the settings with the live server. This prints them, and only the names of secrets:

```sh
gcloud run services describe playchessbooks-api --region=europe-west1 \
  --format='yaml(spec.template.spec.containers[0].env)'
```

Any that differ go into `wrangler.jsonc`. To let preview builds of the website use the API, add the
variable `CORS_ORIGIN_REGEX` in the dashboard, with the value Cloud Run has.

### 5. Try it, with the website unchanged

```sh
curl https://api.playchessbooks.site/api/v1/health   # {"status":"ok","asleep":true}
curl https://api.playchessbooks.site/api/v1/styles   # starts the container
```

Then try a build of the website that uses it, with your own account (needs `CORS_ORIGIN_REGEX`):
set `VITE_API_BASE` and `VITE_BOOK_FILES_URL` to `https://api.playchessbooks.site`, next to the
site's other `VITE_` values, and in `frontend/` run `npm run build` and
`npx wrangler versions upload`. It prints a preview address and changes nothing on the site. Read a
long PDF page, a photo and a board, ask the coach, open and keep a book. In the container's
metrics, memory should stay under 1.5 GB (CI checks the same with the test pages).

### 6. Copy the book files

Add the secret `SUPABASE_SECRET_KEY` (Supabase > Project Settings > API Keys > *New secret key*,
named `copy-book-files`). Every 5 minutes the Worker copies up to 4 files and checks each one: the
bytes that left Supabase and the bytes in R2 must have the same MD5. It changes nothing in
Supabase. Wait until the log says that none is left:

```
BOOK_COPY {"total":20,"inR2":20,"copied":0,"failed":[],"left":0,"goneFromSupabase":[]}
```

### 7. Switch the website

In the `playchessbooks` Worker's **build** variables, set both to `https://api.playchessbooks.site`:

- `VITE_API_BASE` (now the Cloud Run address)
- `VITE_BOOK_FILES_URL` (new)

Retry the last build. The privacy page then names Cloudflare for both, and changes its date.

Pages already open keep using Cloud Run and Supabase, which still work. Leave
`SUPABASE_SECRET_KEY` in place for now: a PDF that such a page saves is copied within minutes.

### 8. After two quiet weeks

1. Look at the last `BOOK_COPY` line: `left` must be 0. Files in `goneFromSupabase` were deleted by
   an app from before the switch; delete them from R2 by hand.
2. Set `LEGACY_FILES` to `"false"`, and **delete the secret `SUPABASE_SECRET_KEY`** here and in
   Supabase.
3. Only then delete the old files in Supabase and the Cloud Run service, and turn off the
   *Deploy backend* workflow. This step can't be undone, so keep a copy of the files first.

## Going back

- **The server:** set `VITE_API_BASE` back to the Cloud Run address and retry the build. It takes a
  few minutes and loses nothing. Cloud Run costs nothing while nobody calls it.
- **The book files:** keep `VITE_BOOK_FILES_URL`. PDFs saved since the switch are only in R2, so
  without it those books would ask for their PDF again.
- **A bad release of this Worker:** *Deployments > Roll back*.

## Costs

The plan is $5 a month. At the use of December 2026 the container adds about $1.40 (an estimate from
the server's logs), and the book files fit in R2's free 10 GB. A
check of `/api/v1/health` doesn't start the container.

An early start that nobody uses costs its 5 minutes, about a third of a US cent once the plan's
included 25 GiB-hours a month (6 hours of this size) are used up.

## Errors and logs

Everything is in the dashboard under *Workers & Pages > playchessbooks-api > Observability*, for 7
days. Container output doesn't show up there by itself (none did on December 29, 2026), so the
backend keeps its log lines in memory (`LOG_DRAIN`, `backend/app/logbuffer.py`) and the Worker
collects and logs them after each request. Search for `ERROR app.`, `CLIENT_ERROR` or
`BACKEND_FAILED` (the container didn't start or answer). Lines written after the last request before
the container sleeps are lost.

The metrics dashboard counts them and emails about errors:
[dashboard/README.md](../dashboard/README.md), "Alert emails". It has to be deployed before this
Worker, which names it in `tail_consumers`.

## Working on it

```sh
npm run typecheck
npm test
npx wrangler deploy --dry-run   # checks the settings, uploads nothing
```
