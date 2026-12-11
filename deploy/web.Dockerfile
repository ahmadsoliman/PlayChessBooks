# SPDX-License-Identifier: GPL-3.0-or-later
# Production web server: the built frontend served by Caddy, which also proxies /api to the
# backend and gets HTTPS certificates automatically. Build context: the repository root.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The public address, for link previews (og:image needs an absolute URL). Optional.
ARG SITE_URL=""
RUN SITE_URL="$SITE_URL" npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
