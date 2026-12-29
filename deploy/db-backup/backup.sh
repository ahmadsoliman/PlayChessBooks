#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Dumps the Supabase database to a file and proves that the file restores: it loads the dump into
# a throwaway Postgres on this machine, compares every table with the live one, row by row, and
# deletes that copy again. Used by .github/workflows/backup-db.yml (docs/deploy.md, "Database
# backups"). The live database is only read.
#
#   SUPABASE_DB_URL=postgresql://... deploy/db-backup/backup.sh <file to write>
#
# Needs the Postgres 17 programs, server included (PG_BIN), and a user other than root.
#
# The repository is public, and so are its workflow logs. So this prints table names and sizes
# only: no row, no count of accounts, and no database message that could quote a row.
set -euo pipefail

OUT="${1:?Usage: backup.sh <file to write>}"
: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL (docs/deploy.md, Database backups).}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
# Checks that the server is Supabase's, unless the address itself says otherwise.
export PGSSLMODE="${PGSSLMODE:-verify-full}" PGSSLROOTCERT="${PGSSLROOTCERT:-$HERE/supabase-ca.crt}"
export PGCONNECT_TIMEOUT=30
# auth: accounts. public: libraries and subscriptions. private: limits, billing events, use.
# supabase_migrations: which migrations the database has.
SCHEMAS="auth public private supabase_migrations"

umask 077
TMP="$(mktemp -d)"
cleanup() {
  "$PG_BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
fail() { echo "::error::$1" >&2; exit 1; }

# One line per table: its name, its number of rows, and a hash of all of them.
fingerprint="
  select format('select %L, count(*), md5(coalesce(string_agg(h, '''' order by h collate \"C\"), '''')) '
                'from (select md5(t::text) as h from only %I.%I t) rows',
                n.nspname || '.' || c.relname, n.nspname, c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r' and n.nspname = any (string_to_array('$SCHEMAS', ' '))
   order by n.nspname, c.relname \gexec"

# ---- Dump --------------------------------------------------------------------------------------
# The dump and the numbers to compare it with must show the same moment, or a lesson saved in
# between would look like a fault. So one session keeps a snapshot open and both read from it.
coproc LIVE { exec "$PG_BIN/psql" "$SUPABASE_DB_URL" -XqAt -v ON_ERROR_STOP=1; }
exec 3<&"${LIVE[0]}" 4>&"${LIVE[1]}"
# shellcheck disable=SC2153 # set by coproc; it is gone once the session ends, so keep a copy
live_pid=$LIVE_PID
cat >&4 <<SQL
set timezone = 'UTC';
begin isolation level repeatable read read only;
\o $TMP/roles.sql
select format('create role %I;', rolname) from pg_roles where rolname !~ '^pg_';
\o
select pg_export_snapshot();
SQL
snapshot=""
read -r -t 60 snapshot <&3 || true
[ -n "$snapshot" ] || fail "Couldn't open the database. The message above says why (docs/deploy.md, Database backups)."

schema_args=()
for s in $SCHEMAS; do schema_args+=("--schema=$s"); done
"$PG_BIN/pg_dump" "$SUPABASE_DB_URL" --snapshot="$snapshot" --format=custom \
  "${schema_args[@]}" --file="$TMP/db.dump" || fail "The dump failed. No backup was made."

printf '%s\n' "\\o $TMP/live.txt" "$fingerprint" '\o' 'commit;' '\q' >&4
exec 4>&-
wait "$live_pid" || fail "Couldn't read the tables to compare the dump with."

# ---- Restore into an empty, throwaway database ---------------------------------------------------
"$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust --encoding=UTF8 --locale=C >/dev/null
"$PG_BIN/pg_ctl" -D "$TMP/data" -l "$TMP/server.log" -w \
  -o "-c listen_addresses='' -c unix_socket_directories='$TMP' -c fsync=off" start >/dev/null
export PGSSLMODE=disable
copy=(-h "$TMP" -U postgres -d postgres)
# The dump names the project's roles in its access rules. "postgres" is there already.
"$PG_BIN/psql" "${copy[@]}" -Xq -f "$TMP/roles.sql" >/dev/null 2>&1 || true
"$PG_BIN/psql" "${copy[@]}" -Xq -c 'drop schema public' >/dev/null
if ! "$PG_BIN/pg_restore" "${copy[@]}" --exit-on-error "$TMP/db.dump" 2>"$TMP/restore.log"; then
  # Only which table or rule it was: the rest of the message can quote a row.
  grep -oE '^Command was: .*|COPY failed for table "[^"]*"|TOC entry .*' "$TMP/restore.log" >&2 || true
  fail "The dump doesn't restore (the part named above). Nothing was uploaded."
fi
printf '%s\n' "set timezone = 'UTC';" "$fingerprint" \
  | "$PG_BIN/psql" "${copy[@]}" -XqAt -v ON_ERROR_STOP=1 >"$TMP/copy.txt" 2>/dev/null \
  || fail "Couldn't read the restored copy. Nothing was uploaded."

# ---- Compare -------------------------------------------------------------------------------------
if ! cmp -s "$TMP/live.txt" "$TMP/copy.txt"; then
  diff "$TMP/live.txt" "$TMP/copy.txt" | sed -n 's/^[<>] \([^|]*\)|.*/\1/p' | sort -u >&2
  fail "The restored copy differs from the live database in the tables above. Nothing was uploaded."
fi
# A dump of an emptied database is a faithful copy too, and useless.
for table in auth.users auth.identities public.lessons public.books private.limits; do
  grep -q "^$table|[1-9]" "$TMP/live.txt" \
    || fail "$table is empty or missing in the live database. Nothing was uploaded; look at it before anything else."
done

read_bytes=$("$PG_BIN/pg_restore" -f - "$TMP/db.dump" | wc -c)
mv "$TMP/db.dump" "$OUT"
echo "Restored into an empty database and compared: all $(wc -l <"$TMP/live.txt" | tr -d ' ') tables are identical, accounts included."
echo "Backup file: $(wc -c <"$OUT" | tr -d ' ') bytes. Read from Supabase: about $read_bytes bytes."
