# SPDX-License-Identifier: GPL-3.0-or-later
# Production web server: the built frontend served by Caddy, which also proxies /api to the
# backend and gets HTTPS certificates automatically. Build context: the repository root.
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The public address, for link previews (og:image needs an absolute URL). Optional.
ARG SITE_URL=""
# Accounts: the Supabase project URL and its publishable key (public; never the secret key).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
# Optional: Cloudflare Turnstile at sign-up (docs/accounts.md). Public site key.
ARG VITE_TURNSTILE_SITE_KEY=""
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" \
 && SITE_URL="$SITE_URL" VITE_SUPABASE_URL="$VITE_SUPABASE_URL" \
    VITE_SUPABASE_PUBLISHABLE_KEY="$VITE_SUPABASE_PUBLISHABLE_KEY" \
    VITE_TURNSTILE_SITE_KEY="$VITE_TURNSTILE_SITE_KEY" npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
COPY --from=build /app/build/csp.caddy /etc/caddy/csp.caddy
