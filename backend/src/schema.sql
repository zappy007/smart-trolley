-- Smart Trolley schema (PostgreSQL). Same SQL runs on PGlite (dev) and real Postgres (prod).
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);

CREATE TABLE IF NOT EXISTS areas (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'area',
  min_stock INT NOT NULL DEFAULT 0, sort INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL, pin_hash TEXT NOT NULL, area_id TEXT, active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS products (
  part_no TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Sub-assembly',
  units_per_container INT NOT NULL DEFAULT 12
);

CREATE TABLE IF NOT EXISTS rejection_codes (
  code TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL, severity TEXT
);

CREATE TABLE IF NOT EXISTS routes (
  from_area TEXT NOT NULL, to_area TEXT NOT NULL, allowed BOOLEAN NOT NULL DEFAULT TRUE,
  needs_approval BOOLEAN NOT NULL DEFAULT FALSE, travel_min INT NOT NULL DEFAULT 20,
  PRIMARY KEY (from_area, to_area)
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,                 -- trolley | bin
  subtype TEXT NOT NULL,              -- Kitting | WIP rack | FG cart | Bin
  status TEXT NOT NULL DEFAULT 'available',
  area_id TEXT,
  capacity INT NOT NULL DEFAULT 12,
  max_load_kg INT,
  tag TEXT UNIQUE,
  part_no TEXT, batch TEXT, load_qty INT NOT NULL DEFAULT 0,
  pm_interval_days INT NOT NULL DEFAULT 30,
  last_pm_at TIMESTAMPTZ, next_pm_at TIMESTAMPTZ,
  last_move_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status_since TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_check_at TIMESTAMPTZ, last_check_result TEXT,
  model TEXT, supplier TEXT, cost_centre TEXT, purchase_date DATE, part_group TEXT,
  bin_slots TEXT, notes TEXT, active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assets_status_idx ON assets(status);
CREATE INDEX IF NOT EXISTS assets_area_idx ON assets(area_id, status);
CREATE INDEX IF NOT EXISTS assets_move_idx ON assets(last_move_at);

CREATE TABLE IF NOT EXISTS movements (
  id SERIAL PRIMARY KEY,
  asset_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'internal', -- internal | return | external
  from_area TEXT, to_area TEXT, to_detail TEXT,
  part_no TEXT, batch TEXT, qty INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_transit', -- draft | awaiting_approval | in_transit | received | hold | rejected
  departed_at TIMESTAMPTZ, expected_at TIMESTAMPTZ, received_at TIMESTAMPTZ,
  departed_by TEXT, received_by TEXT,
  judgement TEXT, code TEXT, counted_qty INT, remarks TEXT,
  rule_results JSONB, receipt_checks JSONB, approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mov_asset_idx ON movements(asset_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mov_status_idx ON movements(status, expected_at);
CREATE INDEX IF NOT EXISTS mov_dep_idx ON movements(departed_at);
CREATE INDEX IF NOT EXISTS mov_rec_idx ON movements(received_at);

CREATE TABLE IF NOT EXISTS health_checks (
  id SERIAL PRIMARY KEY, asset_id TEXT NOT NULL, shift_date DATE NOT NULL, shift TEXT NOT NULL,
  area_id TEXT, result TEXT NOT NULL, severity TEXT, items JSONB NOT NULL DEFAULT '{}'::jsonb,
  ng_code TEXT, note TEXT, photo TEXT, by_user TEXT, ticket_id INT, at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hc_idx ON health_checks(shift_date, shift, asset_id);

CREATE TABLE IF NOT EXISTS health_sessions (
  shift_date DATE NOT NULL, shift TEXT NOT NULL, readers_online INT DEFAULT 22, readers_total INT DEFAULT 22,
  signed_off_by TEXT, signed_off_at TIMESTAMPTZ, PRIMARY KEY (shift_date, shift)
);

CREATE TABLE IF NOT EXISTS health_not_found (
  shift_date DATE NOT NULL, shift TEXT NOT NULL, asset_id TEXT NOT NULL, found_at TIMESTAMPTZ,
  PRIMARY KEY (shift_date, shift, asset_id)
);

CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  asset_id TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- ng | breakdown | pm
  pm_type TEXT,                        -- weekly | monthly | quarterly
  stage TEXT NOT NULL DEFAULT 'reported', -- reported|assigned|in_repair|test|qa_release|awaiting_acceptance|closed
  priority TEXT NOT NULL DEFAULT 'medium',
  severity TEXT, ng_code TEXT, issue TEXT NOT NULL,
  reporter_id INT, reporter_name TEXT, assignee TEXT,
  waiting_parts BOOLEAN NOT NULL DEFAULT FALSE,
  before_photo TEXT, after_photo TEXT, repair_notes TEXT, parts TEXT, tests TEXT,
  rating INT, reopen_count INT NOT NULL DEFAULT 0, reopen_reason TEXT,
  due_date DATE, sla_due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), assigned_at TIMESTAMPTZ, started_at TIMESTAMPTZ,
  repaired_at TIMESTAMPTZ, closed_at TIMESTAMPTZ,
  findings TEXT, action TEXT, pm_minutes INT, parts_cost NUMERIC, closed_outcome TEXT
);
CREATE INDEX IF NOT EXISTS tk_stage_idx ON tickets(stage);
CREATE INDEX IF NOT EXISTS tk_asset_idx ON tickets(asset_id);
CREATE INDEX IF NOT EXISTS tk_created_idx ON tickets(created_at);

CREATE TABLE IF NOT EXISTS ticket_events (
  id SERIAL PRIMARY KEY, ticket_id INT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), text TEXT NOT NULL, by_user TEXT
);
CREATE INDEX IF NOT EXISTS te_idx ON ticket_events(ticket_id, at);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), type TEXT NOT NULL,
  asset_id TEXT, by_user TEXT, payload JSONB
);
CREATE INDEX IF NOT EXISTS ev_at_idx ON events(at DESC);

CREATE TABLE IF NOT EXISTS scans (
  id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), asset_id TEXT, by_user TEXT, ok BOOLEAN NOT NULL DEFAULT TRUE, method TEXT
);
CREATE INDEX IF NOT EXISTS scans_at_idx ON scans(at DESC);

CREATE TABLE IF NOT EXISTS uploads (
  id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), dataset TEXT NOT NULL, filename TEXT,
  by_user TEXT, rows_total INT, rows_ok INT, rows_failed INT, errors JSONB
);

CREATE TABLE IF NOT EXISTS idempotency (key TEXT PRIMARY KEY, status INT NOT NULL, body TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ingest_events (event_id TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ev_type_idx ON events(type, at DESC);
CREATE INDEX IF NOT EXISTS mov_to_idx ON movements(to_area, status);
ALTER TABLE products ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'pcs';
ALTER TABLE products ADD COLUMN IF NOT EXISTS customer TEXT;
ALTER TABLE areas ADD COLUMN IF NOT EXISTS zone TEXT NOT NULL DEFAULT 'Other';
ALTER TABLE users ADD COLUMN IF NOT EXISTS areas JSONB NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS readers (id TEXT PRIMARY KEY, name TEXT NOT NULL, area_id TEXT, active BOOLEAN NOT NULL DEFAULT TRUE, last_seen TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS movements_dep ON movements(departed_at);
