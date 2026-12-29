#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Uploads a dump to the backup bucket as daily.dump, and on Sundays (UTC) or with WEEKLY=true as
# weekly.dump too. The bucket keeps the files these replace (setup.sh). Used by
# .github/workflows/backup-db.yml; needs BUCKET and TOKEN, a Google access token.
#
# It calls the API directly because `gcloud storage cp` looks at the bucket first, and the backup
# account may only write.
set -euo pipefail

FILE="${1:?Usage: upload.sh <file>}"
: "${BUCKET:?}" "${TOKEN:?}"
API="${STORAGE_API:-https://storage.googleapis.com}"
[ -s "$FILE" ] || { echo "::error::There is no dump to upload." >&2; exit 1; }
md5="$(openssl md5 -binary "$FILE" | base64)"

names=(daily.dump)
if [ "${WEEKLY:-}" = true ] || [ "$(date -u +%u)" = 7 ]; then names+=(weekly.dump); fi

for name in "${names[@]}"; do
  # The token goes in through a file descriptor, so it isn't on the command line.
  saved="$(curl -sS --fail-with-body --retry 3 -X POST --data-binary "@$FILE" \
    -H @<(printf 'Authorization: Bearer %s' "$TOKEN") -H 'Content-Type: application/octet-stream' \
    "$API/upload/storage/v1/b/$BUCKET/o?uploadType=media&name=$name")" \
    || { echo "$saved" >&2; echo "::error::Google Cloud didn't take $name. The older copies are still there." >&2; exit 1; }
  [ "$(jq -r .md5Hash <<<"$saved")" = "$md5" ] \
    || { echo "::error::$name arrived damaged in the bucket. The older copies are still there." >&2; exit 1; }
  echo "Saved $name ($(wc -c <"$FILE" | tr -d ' ') bytes)."
done
