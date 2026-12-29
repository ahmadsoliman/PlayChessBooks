-- SPDX-License-Identifier: GPL-3.0-or-later
-- The account the daily backup reads the database with (docs/deploy.md, "Database backups"). It
-- can read every table, past row-level security, and change nothing. It can't sign in until
-- deploy/db-backup/setup.sh gives it a password.
create role pcb_backup nologin bypassrls connection limit 4;
grant pg_read_all_data to pcb_backup;
alter role pcb_backup set default_transaction_read_only = on;
alter role pcb_backup set statement_timeout = '5min';
