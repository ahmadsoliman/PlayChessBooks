#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Applies every migration to a fresh database on a local Postgres (16+) with a Supabase stub,
# then runs each *.test.sql. Nothing touches the real project.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
db=pcb_migration_test
run() { psql -v ON_ERROR_STOP=1 -q -d "$db" -f "$1"; }
for t in tests/*.test.sql; do
  # Each test file starts from the migrations alone.
  psql -v ON_ERROR_STOP=1 -q -c "drop database if exists $db" -c "create database $db"
  run tests/supabase_stub.sql
  for f in migrations/*.sql; do run "$f"; done
  echo "== $t"
  run "$t" 2>&1 | grep -E 'ok:|FAILED|ERROR|PASSED'
done
