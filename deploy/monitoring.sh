#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Alerts for the hosted app (docs/deploy.md, "Alerts"). Run once on your Mac, signed in with
# gcloud as the project owner. Running it again changes nothing that already exists.
#
#   ALERT_EMAIL=you@example.com SITE_HOST=playchessbooks.example.workers.dev ./deploy/monitoring.sh
#
# It creates:
#   - an email notification channel for ALERT_EMAIL,
#   - an uptime check on the website (SITE_HOST), every 15 minutes, with an alert when it fails,
#   - log alerts on the backend: server errors (HTTP 5xx), errors in the backend's own logs,
#     errors reported by browsers (CLIENT_ERROR) and a reached daily AI-reading limit
#     (DAILY_LIMIT_REACHED). Each sends at most one email an hour (5xx: every 30 minutes).
#
# The backend's /api/v1/health is not checked by default: Cloud Run bills the instance while it
# is up, and checks every 15 minutes from 3 regions would keep it up all the time. Set
# API_UPTIME=1 to add that check anyway.
set -euo pipefail

PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
SERVICE="${SERVICE:-playchessbooks-api}"
REGION="${REGION:-europe-west1}"
: "${ALERT_EMAIL:?Set ALERT_EMAIL to the address that gets the alerts.}"
: "${SITE_HOST:?Set SITE_HOST to the website host name, without https://.}"
[ -n "$PROJECT" ] || { echo "Set PROJECT or run: gcloud config set project <id>" >&2; exit 1; }

API="https://monitoring.googleapis.com/v3/projects/$PROJECT"
TOKEN="$(gcloud auth print-access-token)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

gcloud services enable monitoring.googleapis.com logging.googleapis.com --project "$PROJECT"

# ---- Email channel ---------------------------------------------------------------------------
# The notification channel commands are not in gcloud's GA set, so this uses the REST API.
channel="$(curl -fsS -H "Authorization: Bearer $TOKEN" \
  --get --data-urlencode "filter=type=\"email\" AND labels.email_address=\"$ALERT_EMAIL\"" \
  "$API/notificationChannels" | sed -n 's/.*"name": "\(projects\/[^"]*\)".*/\1/p' | head -1)"
if [ -z "$channel" ]; then
  channel="$(curl -fsS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d "{\"type\":\"email\",\"displayName\":\"PlayChessBooks alerts\",\"labels\":{\"email_address\":\"$ALERT_EMAIL\"}}" \
    "$API/notificationChannels" | sed -n 's/.*"name": "\(projects\/[^"]*\)".*/\1/p' | head -1)"
  echo "Created the email channel $channel"
else
  echo "Email channel exists: $channel"
fi

policy_exists() {
  [ -n "$(gcloud monitoring policies list --project "$PROJECT" \
    --filter="displayName=\"$1\"" --format='value(name)')" ]
}

# ---- Uptime checks ---------------------------------------------------------------------------
uptime_check() { # display name, host, path
  local id
  id="$(gcloud monitoring uptime list-configs --project "$PROJECT" \
    --filter="displayName=\"$1\"" --format='value(name)' | sed 's#.*/##' | head -1)"
  if [ -z "$id" ]; then
    gcloud monitoring uptime create "$1" --project "$PROJECT" \
      --resource-type=uptime-url --resource-labels="host=$2,project_id=$PROJECT" \
      --protocol=https --path="$3" --period=15 --timeout=10 \
      --regions=europe,usa-virginia,asia-pacific >/dev/null
    id="$(gcloud monitoring uptime list-configs --project "$PROJECT" \
      --filter="displayName=\"$1\"" --format='value(name)' | sed 's#.*/##' | head -1)"
    echo "Created the uptime check $1" >&2
  fi
  echo "$id"
}

uptime_alert() { # display name, check id
  policy_exists "$1" && { echo "Alert exists: $1"; return; }
  cat >"$TMP/uptime.json" <<EOF
{
  "displayName": "$1",
  "combiner": "OR",
  "conditions": [{
    "displayName": "Uptime check failing",
    "conditionThreshold": {
      "filter": "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"$2\"",
      "aggregations": [{
        "alignmentPeriod": "1200s",
        "perSeriesAligner": "ALIGN_NEXT_OLDER",
        "crossSeriesReducer": "REDUCE_COUNT_FALSE",
        "groupByFields": ["resource.label.*"]
      }],
      "comparison": "COMPARISON_GT",
      "thresholdValue": 1,
      "duration": "0s",
      "trigger": {"count": 1}
    }
  }],
  "documentation": {"content": "The check from several regions failed. Open the address in a browser; see docs/deploy.md, Troubleshooting.", "mimeType": "text/markdown"},
  "notificationChannels": ["$channel"]
}
EOF
  gcloud monitoring policies create --project "$PROJECT" --policy-from-file="$TMP/uptime.json" >/dev/null
  echo "Created the alert: $1"
}

site_check="$(uptime_check "PlayChessBooks website" "$SITE_HOST" "/")"
uptime_alert "PlayChessBooks website is down" "$site_check"

if [ "${API_UPTIME:-0}" = "1" ]; then
  api_host="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" \
    --format='value(status.url)' | sed 's#https://##')"
  api_check="$(uptime_check "PlayChessBooks API health" "$api_host" "/api/v1/health")"
  uptime_alert "PlayChessBooks API is down" "$api_check"
fi

# ---- Log alerts ------------------------------------------------------------------------------
RUN_LOGS="resource.type=\\\"cloud_run_revision\\\" AND resource.labels.service_name=\\\"$SERVICE\\\""

log_alert() { # display name, filter (JSON-escaped), minutes between emails, what to do
  policy_exists "$1" && { echo "Alert exists: $1"; return; }
  cat >"$TMP/log.json" <<EOF
{
  "displayName": "$1",
  "combiner": "OR",
  "conditions": [{
    "displayName": "$1",
    "conditionMatchedLog": {"filter": "$2"}
  }],
  "alertStrategy": {
    "notificationRateLimit": {"period": "$(($3 * 60))s"},
    "autoClose": "1800s"
  },
  "documentation": {"content": "$4", "mimeType": "text/markdown"},
  "notificationChannels": ["$channel"]
}
EOF
  gcloud monitoring policies create --project "$PROJECT" --policy-from-file="$TMP/log.json" >/dev/null
  echo "Created the alert: $1"
}

log_alert "PlayChessBooks API server errors" \
  "$RUN_LOGS AND httpRequest.status>=500" 30 \
  "The API answered 5xx. Open Logs Explorer for the service and look at the requests around the alert time."
log_alert "PlayChessBooks backend errors" \
  "$RUN_LOGS AND textPayload=~\\\"^ERROR app[.]\\\" AND NOT textPayload:\\\"CLIENT_ERROR\\\"" 60 \
  "The backend logged an error (a failed reading, a crash). Logs Explorer: textPayload:\\\"ERROR app.\\\""
log_alert "PlayChessBooks browser errors" \
  "$RUN_LOGS AND textPayload:\\\"CLIENT_ERROR\\\"" 60 \
  "A browser reported an error. Logs Explorer: textPayload:\\\"CLIENT_ERROR\\\" shows the message, stack, page and release."
log_alert "PlayChessBooks daily AI-reading limit reached" \
  "$RUN_LOGS AND textPayload:\\\"DAILY_LIMIT_REACHED\\\"" 60 \
  "Someone hit a daily AI-reading limit (scope=budget: per account or per reader in the database; scope=process: the instance's own cap). Limits are in private.limits (docs/security.md)."

echo "Done. Check the email address: Google sends no confirmation, but alerts go there from now on."
