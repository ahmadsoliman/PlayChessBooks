#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# One-time setup of the daily database backup (docs/deploy.md, "Database backups"). Run it on your
# Mac, signed in with gcloud as the project owner:
#
#   deploy/db-backup/setup.sh
#
# It is safe to run again: what exists is kept, and the backup account gets a new password.
#   1. Google Cloud: a private bucket that keeps the last 3 daily and 4 weekly copies, and an
#      account for GitHub that can only write there.
#   2. Supabase: a password for pcb_backup, the read-only account the backup signs in with. You
#      paste one line into the SQL editor. The password is made here and never shown.
#   3. GitHub: two variables and the secret SUPABASE_DB_URL.
set -euo pipefail

PROJECT="${PROJECT:-playchessbooks-20199}"
BUCKET="${BUCKET:-$PROJECT-db-backups}"
REPO="${REPO:-ahmadsoliman/PlayChessBooks}"
REPO_ID="${REPO_ID:-1490143751}"
SUPABASE_REF="${SUPABASE_REF:-zozuecpvrtxhiucodnah}"
POOLER="${POOLER:-aws-1-eu-west-1.pooler.supabase.com}"
ACCOUNT="pcb-backup@$PROJECT.iam.gserviceaccount.com"

for tool in gcloud openssl python3; do
  command -v "$tool" >/dev/null || { echo "$tool is missing on this computer." >&2; exit 1; }
done
umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
g() { gcloud --project "$PROJECT" --quiet "$@"; }

# ---- 1. Google Cloud ------------------------------------------------------------------------------
echo "Google Cloud: the bucket gs://$BUCKET"
g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 \
  || g storage buckets create "gs://$BUCKET" --location=europe-west1 \
    --uniform-bucket-level-access --public-access-prevention
# Every backup replaces the file daily.dump (Sundays weekly.dump too), and the bucket keeps the
# replaced ones as older versions. They are deleted by count, never by age: if backups stop, the
# last copies stay for as long as it takes to notice.
cat >"$TMP/lifecycle.json" <<'JSON'
{"rule": [
  {"action": {"type": "Delete"},
   "condition": {"isLive": false, "numNewerVersions": 3, "matchesPrefix": ["daily.dump"]}},
  {"action": {"type": "Delete"},
   "condition": {"isLive": false, "numNewerVersions": 4, "matchesPrefix": ["weekly.dump"]}}
]}
JSON
# Soft delete: a copy that is deleted, by mistake or by someone else, can be brought back for 7 days.
g storage buckets update "gs://$BUCKET" --versioning --lifecycle-file="$TMP/lifecycle.json" \
  --public-access-prevention --soft-delete-duration=7d

echo "Google Cloud: the account $ACCOUNT"
g iam service-accounts describe "$ACCOUNT" >/dev/null 2>&1 \
  || g iam service-accounts create pcb-backup --display-name="PlayChessBooks database backups"
# Replacing a file counts as deleting it, so the account may do both. It can't read or list.
role_args=(--title="Write database backups" --stage=GA
  "--permissions=storage.objects.create,storage.objects.delete")
if g iam roles describe pcbBackupWriter >/dev/null 2>&1; then
  g iam roles update pcbBackupWriter "${role_args[@]}" >/dev/null
else
  g iam roles create pcbBackupWriter "${role_args[@]}" >/dev/null
fi
number="$(g projects describe "$PROJECT" --format='value(projectNumber)')"
retry() { # a new account takes some seconds to be known everywhere
  for _ in 1 2 3 4 5; do
    "$@" >/dev/null 2>"$TMP/err" && return 0
    sleep 10
  done
  cat "$TMP/err" >&2
  return 1
}
retry g storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$ACCOUNT" --role="projects/$PROJECT/roles/pcbBackupWriter"
# The same trust as "Deploy backend": this repository's main branch only.
retry g iam service-accounts add-iam-policy-binding "$ACCOUNT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"

# ---- 2. Supabase ----------------------------------------------------------------------------------
password="$(openssl rand -hex 24)"
# Postgres gets the password's SCRAM hash, not the password: the SQL editor keeps what you run,
# and the database logs it.
hash="$(PCB_PASSWORD="$password" python3 - <<'PY'
import base64, hashlib, hmac, os
b64 = lambda b: base64.b64encode(b).decode()
salt = os.urandom(16)
key = hashlib.pbkdf2_hmac('sha256', os.environ['PCB_PASSWORD'].encode(), salt, 4096)
stored = hashlib.sha256(hmac.new(key, b'Client Key', 'sha256').digest()).digest()
server = hmac.new(key, b'Server Key', 'sha256').digest()
print(f'SCRAM-SHA-256$4096:{b64(salt)}${b64(stored)}:{b64(server)}')
PY
)"
sql="alter role pcb_backup with login password '$hash';"
echo
echo "Supabase: paste this line into the SQL editor and run it:"
echo "  https://supabase.com/dashboard/project/$SUPABASE_REF/sql/new"
echo
echo "$sql"
if command -v pbcopy >/dev/null; then
  printf %s "$sql" | pbcopy
  echo "(It is in your clipboard.)"
fi
echo
read -rp "Press Enter when it has run. "

# ---- 3. GitHub ------------------------------------------------------------------------------------
url="postgresql://pcb_backup.$SUPABASE_REF:$password@$POOLER:5432/postgres"
echo
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh variable set GCP_BACKUP_BUCKET --repo "$REPO" --body "$BUCKET"
  gh variable set GCP_BACKUP_SERVICE_ACCOUNT --repo "$REPO" --body "$ACCOUNT"
  printf %s "$url" | gh secret set SUPABASE_DB_URL --repo "$REPO"
  gh workflow run backup-db.yml --repo "$REPO" -f weekly=true
  echo "Done. The first backup is running: https://github.com/$REPO/actions/workflows/backup-db.yml"
else
  echo "GitHub: add two variables at https://github.com/$REPO/settings/variables/actions"
  echo "  GCP_BACKUP_BUCKET            $BUCKET"
  echo "  GCP_BACKUP_SERVICE_ACCOUNT   $ACCOUNT"
  echo "and one secret at https://github.com/$REPO/settings/secrets/actions"
  if command -v pbcopy >/dev/null; then
    printf %s "$url" | pbcopy
    echo "  SUPABASE_DB_URL              paste it: the value is in your clipboard, and not shown here"
    read -rp "Press Enter when all three are saved (this empties the clipboard). "
    printf '' | pbcopy
  else
    echo "  SUPABASE_DB_URL              $url"
  fi
  echo "Then start the first backup: https://github.com/$REPO/actions/workflows/backup-db.yml"
  echo "> Run workflow, with \"weekly\" ticked."
fi
