-- SPDX-License-Identifier: GPL-3.0-or-later
-- The dashboard's own D1 database. Safe to run again: it only adds what is missing.

-- One row per check of the website.
create table if not exists checks (
  target text not null,          -- 'site' ('api' in rows from before Dec 29, 2026)
  at integer not null,           -- unix seconds
  ok integer not null,           -- 1 when the answer was 2xx/3xx in time
  status integer,                -- HTTP status, null on a network error or timeout
  ms integer                     -- time to the answer
);
create index if not exists checks_target_at on checks (target, at);

-- The backend on Cloudflare (src/sources/server.ts), kept for 90 days, log lines for 30. No reader
-- is in here: no address, account or lesson.
create table if not exists server_days (
  day text primary key,          -- UTC
  requests integer not null,
  s4xx integer not null,
  s5xx integer not null
);
-- How many requests took how long, in steps of 10%.
create table if not exists server_times (
  day text not null,
  ms integer not null,
  n integer not null,
  primary key (day, ms)
);
-- Failed requests, and the errors and warnings in the backend's log.
create table if not exists server_events (
  id integer primary key autoincrement,
  at integer not null,           -- unix seconds
  kind text not null,            -- failed, error, browser, limit, warning or paywall
  text text not null             -- empty after 30 days
);
create index if not exists server_events_at on server_events (at);
create index if not exists server_events_kind on server_events (kind, id);
-- What the last alert email of each kind covered (src/alerts.ts).
create table if not exists server_alerts (
  kind text primary key,
  last_id integer not null,
  sent_at integer not null       -- unix seconds
);
