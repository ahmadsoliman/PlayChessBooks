#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Puts a database backup into a Supabase project: the same one, or a new one that has the
# migrations (docs/deploy.md, "Restoring"). It REPLACES everything in the accounts, library and
# billing tables with what the backup holds.
#
#   deploy/db-backup/restore.sh <backup file>
#
# It asks for the project's connection string (the "Session pooler" one, user postgres, with the
# database password in it) without showing it, or takes it from TARGET_DB_URL. All of it happens
# in one transaction: if anything fails, the project stays as it was. What the project held
# before is first saved next to the backup, so a restore can be undone with this same script.
#
# Needs pg_dump, pg_restore and psql 17 or newer (brew install libpq).
set -euo pipefail

FILE="${1:?Usage: restore.sh <backup file>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
export PGSSLMODE="${PGSSLMODE:-verify-full}" PGSSLROOTCERT="${PGSSLROOTCERT:-$HERE/supabase-ca.crt}"
export PGCONNECT_TIMEOUT=30
for tool in psql pg_dump pg_restore; do
  command -v "$tool" >/dev/null \
    || { echo "$tool is missing. brew install libpq, then: export PATH=\"\$(brew --prefix libpq)/bin:\$PATH\"" >&2; exit 1; }
done
if [ -z "${TARGET_DB_URL:-}" ]; then
  read -rsp "Connection string of the project to restore into (not shown): " TARGET_DB_URL
  echo
fi

umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
sql() { psql "$TARGET_DB_URL" -XqAt -v ON_ERROR_STOP=1 "$@"; }
counts="select (select count(*) from auth.users) || ' accounts, ' || (select count(*) from public.lessons)
  || ' lessons, ' || (select count(*) from public.subscriptions) || ' subscriptions'"

# What to load: the rows of every table in the backup. Not the two lists of applied migrations:
# they describe the project's own tables, not its content.
pg_restore --list "$FILE" | grep -E ' (TABLE DATA|SEQUENCE SET) ' \
  | grep -vE ' TABLE DATA (auth|supabase_migrations) schema_migrations ' >"$TMP/list"
tables="$(sed -nE 's/^.* TABLE DATA ([^ ]+) ([^ ]+) .*$/"\1"."\2"/p' "$TMP/list" | paste -sd, -)"
[ -n "$tables" ] || { echo "$FILE holds no tables." >&2; exit 1; }

echo "The backup is from: $(pg_restore --list "$FILE" | sed -n 's/^;.*Archive created at //p')"
echo "The project has now: $(sql -c "$counts")"
echo "Everything in it is replaced by the backup. What changed since then is lost."
read -rp "Type REPLACE to go on: " answer
[ "$answer" = REPLACE ] || { echo "Nothing was changed."; exit 1; }

before="$(dirname "$FILE")/before-restore-$(date -u +%Y-%m-%dT%H%M%SZ).dump"
pg_dump "$TARGET_DB_URL" --format=custom --schema=auth --schema=public --schema=private --file="$before"
echo "Saved what the project has now to $before"

{
  echo 'begin;'
  # No triggers and no foreign key checks while loading: the rows were checked when they were
  # first saved, and the quota triggers would refuse them.
  echo 'set local session_replication_role = replica;'
  echo 'set local statement_timeout = 0;'
  echo "truncate table $tables;"
  pg_restore --data-only --use-list="$TMP/list" --file=- "$FILE"
  echo 'commit;'
} >"$TMP/load.sql"
sql -f "$TMP/load.sql" >/dev/null

echo "Done. The project has now: $(sql -c "$counts")"
