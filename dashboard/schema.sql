-- SPDX-License-Identifier: GPL-3.0-or-later
-- The dashboard's own D1 database: one row per check of the website.
create table if not exists checks (
  target text not null,          -- 'site' ('api' in rows from before Dec 29, 2026)
  at integer not null,           -- unix seconds
  ok integer not null,           -- 1 when the answer was 2xx/3xx in time
  status integer,                -- HTTP status, null on a network error or timeout
  ms integer                     -- time to the answer
);
create index if not exists checks_target_at on checks (target, at);
