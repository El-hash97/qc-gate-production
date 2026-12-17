CREATE TABLE IF NOT EXISTS production_state (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  date        TEXT NOT NULL DEFAULT '',
  shift       TEXT NOT NULL DEFAULT 'Shift Red',
  operator    TEXT NOT NULL DEFAULT '',
  pic         TEXT NOT NULL DEFAULT '',
  target      INTEGER NOT NULL DEFAULT 0,
  ok1         INTEGER NOT NULL DEFAULT 0,
  repair1     INTEGER NOT NULL DEFAULT 0,
  ng1         INTEGER NOT NULL DEFAULT 0,
  ok2         INTEGER NOT NULL DEFAULT 0,
  repair2     INTEGER NOT NULL DEFAULT 0,
  ng2         INTEGER NOT NULL DEFAULT 0,
  ok3         INTEGER NOT NULL DEFAULT 0,
  repair3     INTEGER NOT NULL DEFAULT 0,
  ng3         INTEGER NOT NULL DEFAULT 0,
  ok4         INTEGER NOT NULL DEFAULT 0,
  repair4     INTEGER NOT NULL DEFAULT 0,
  ng4         INTEGER NOT NULL DEFAULT 0,
  defect_data       JSONB NOT NULL DEFAULT '{}',
  repair_data       JSONB NOT NULL DEFAULT '{}',
  hourly_data       JSONB NOT NULL DEFAULT '{}',
  defect_data_shaft JSONB NOT NULL DEFAULT '{}',
  repair_data_shaft JSONB NOT NULL DEFAULT '{}',
  hourly_data_shaft JSONB NOT NULL DEFAULT '{}',
  hourly_data_cam   JSONB NOT NULL DEFAULT '{}',
  hourly_data_crank JSONB NOT NULL DEFAULT '{}',
  hourly_window     JSONB NOT NULL DEFAULT '{}',
  cycle_time_bc     INTEGER NOT NULL DEFAULT 50,
  entry_logs        JSONB NOT NULL DEFAULT '[]',
  line_stops        JSONB NOT NULL DEFAULT '[]',
  saved_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS history (
  id          SERIAL PRIMARY KEY,
  date        TEXT NOT NULL,
  shift       TEXT NOT NULL,
  operator    TEXT NOT NULL,
  pic         TEXT NOT NULL DEFAULT '',
  target      INTEGER NOT NULL DEFAULT 0,
  ok1         INTEGER NOT NULL DEFAULT 0,
  repair1     INTEGER NOT NULL DEFAULT 0,
  ng1         INTEGER NOT NULL DEFAULT 0,
  ok2         INTEGER NOT NULL DEFAULT 0,
  repair2     INTEGER NOT NULL DEFAULT 0,
  ng2         INTEGER NOT NULL DEFAULT 0,
  ok3         INTEGER NOT NULL DEFAULT 0,
  repair3     INTEGER NOT NULL DEFAULT 0,
  ng3         INTEGER NOT NULL DEFAULT 0,
  ok4         INTEGER NOT NULL DEFAULT 0,
  repair4     INTEGER NOT NULL DEFAULT 0,
  ng4         INTEGER NOT NULL DEFAULT 0,
  defect_data       JSONB NOT NULL DEFAULT '{}',
  repair_data       JSONB NOT NULL DEFAULT '{}',
  hourly_data       JSONB NOT NULL DEFAULT '{}',
  defect_data_shaft JSONB NOT NULL DEFAULT '{}',
  repair_data_shaft JSONB NOT NULL DEFAULT '{}',
  hourly_data_shaft JSONB NOT NULL DEFAULT '{}',
  hourly_data_cam   JSONB NOT NULL DEFAULT '{}',
  hourly_data_crank JSONB NOT NULL DEFAULT '{}',
  hourly_window     JSONB NOT NULL DEFAULT '{}',
  cycle_time_bc     INTEGER NOT NULL DEFAULT 50,
  entry_logs        JSONB NOT NULL DEFAULT '[]',
  line_stops        JSONB NOT NULL DEFAULT '[]',
  saved_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe to re-run against an existing database (e.g. after this migration).
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS entry_logs JSONB NOT NULL DEFAULT '[]';
ALTER TABLE history ADD COLUMN IF NOT EXISTS entry_logs JSONB NOT NULL DEFAULT '[]';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS ok3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS repair3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS ng3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS ok4 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS repair4 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS ng4 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS ok3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS repair3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS ng3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS ok4 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS repair4 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS ng4 INTEGER NOT NULL DEFAULT 0;

-- Per-group breakdown maps for Camshaft + Crankshaft (the dashboard B/C vs
-- Camshaft/Crankshaft toggle). Block Cylinder keeps the original
-- defect_data / repair_data / hourly_data columns.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS defect_data_shaft JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS repair_data_shaft JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_data_shaft JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS defect_data_shaft JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS repair_data_shaft JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_data_shaft JSONB NOT NULL DEFAULT '{}';

-- Per-line hourly snapshots for Camshaft (line 3) and Crankshaft (line 4).
-- hourly_data_shaft is still written as their sum for the merged "Semua"
-- view and Excel export.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_data_cam JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_data_crank JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_data_cam JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_data_crank JSONB NOT NULL DEFAULT '{}';

-- Plant-wide line stops: [{start,end,problem,category}], category in AV/PE/RQ.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS line_stops JSONB NOT NULL DEFAULT '[]';
ALTER TABLE history ADD COLUMN IF NOT EXISTS line_stops JSONB NOT NULL DEFAULT '[]';

-- PIC / Group Leader key ('bernadiktus' | 'koewatno' (legacy: 'suryo') | '').
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS pic TEXT NOT NULL DEFAULT '';
ALTER TABLE history ADD COLUMN IF NOT EXISTS pic TEXT NOT NULL DEFAULT '';

-- Per-product-group targets. target stays as their sum for the History table,
-- Excel export and the dashboard "Semua" view.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS target_bc INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS target_cam INTEGER NOT NULL DEFAULT 0;
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS target_crank INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS target_bc INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS target_cam INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN IF NOT EXISTS target_crank INTEGER NOT NULL DEFAULT 0;

-- Per-hour production target (pcs) per product group, keyed "HH:00".
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_target_bc    JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_target_cam   JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_target_crank JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_target_bc    JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_target_cam   JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_target_crank JSONB NOT NULL DEFAULT '{}';

-- Actual worked window per hour, keyed "HH:00": {"07:00":{"start":"07:00","end":"07:45"}}.
-- Plant-wide; an hour with no entry is the full clock hour. Feeds the OEE
-- availability/performance factors for that hour.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_window JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history          ADD COLUMN IF NOT EXISTS hourly_window JSONB NOT NULL DEFAULT '{}';

-- Cycle time (seconds per piece) for Block Cylinder, the basis of the OEE
-- availability factor: 3600 / cycle_time_bc = pcs an uninterrupted hour yields.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS cycle_time_bc INTEGER NOT NULL DEFAULT 50;
ALTER TABLE history ADD COLUMN IF NOT EXISTS cycle_time_bc INTEGER NOT NULL DEFAULT 50;

-- "HH:00" of the hour manual production input is currently redirected to,
-- instead of the real current hour — '' (the default) means real-time. Live-
-- editing concept only: production_state, not history (an archived shift has
-- no "current hour" to redirect).
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS pinned_hour TEXT NOT NULL DEFAULT '';

-- When the shift was last archived + reset (manual or auto at 07:10 / 19:50
-- WIB, see lib/autoReset.ts). Defaults to now() so adding it never triggers an
-- immediate reset of the running shift.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS last_reset_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Day = 07:00–19:00, Night = 20:00–08:00. Drives which hourly rows are pre-generated.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS shift_time TEXT NOT NULL DEFAULT '';
ALTER TABLE history ADD COLUMN IF NOT EXISTS shift_time TEXT NOT NULL DEFAULT '';

-- Per-line hourly for BC 1TR / 2TR — pin manual input starts from 0 per line.
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_data_bc1 JSONB NOT NULL DEFAULT '{}';
ALTER TABLE production_state ADD COLUMN IF NOT EXISTS hourly_data_bc2 JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_data_bc1 JSONB NOT NULL DEFAULT '{}';
ALTER TABLE history ADD COLUMN IF NOT EXISTS hourly_data_bc2 JSONB NOT NULL DEFAULT '{}';

-- Suspect defect line master data: which foundry process stage(s) a given
-- defect name is suspected to come from. Many-to-many per product — one row
-- per (product, line, defect_name), since e.g. "Gas Hole" is suspect for
-- three different lines at once, and different products come from different
-- process stages ('bc' = BC 1TR + BC 2TR).
-- Defect/repair types added from Master Data on top of the built-in lists
-- in utils/constants.ts — one list per product (bc/camshaft/crankshaft) x
-- kind (defect/repair). Built-in types are never stored here.
CREATE TABLE IF NOT EXISTS defect_types (
  id      SERIAL PRIMARY KEY,
  product TEXT NOT NULL,
  kind    TEXT NOT NULL,
  name    TEXT NOT NULL,
  CONSTRAINT defect_types_product_kind_name_key UNIQUE (product, kind, name)
);

CREATE TABLE IF NOT EXISTS defect_lines (
  id          SERIAL PRIMARY KEY,
  product     TEXT NOT NULL DEFAULT 'bc',
  line        TEXT NOT NULL,
  defect_name TEXT NOT NULL,
  CONSTRAINT defect_lines_product_line_defect_name_key UNIQUE (product, line, defect_name)
);

INSERT INTO defect_lines (product, line, defect_name) VALUES
  ('bc', 'Melting', 'Kandama'), ('bc', 'Melting', 'Yuzakai'), ('bc', 'Melting', 'Pinhole'),
  ('bc', 'Melting', 'Gas Hole'), ('bc', 'Melting', 'Ireboshi'), ('bc', 'Melting', 'Dross'),
  ('bc', 'Moulding', 'Dakon'), ('bc', 'Moulding', 'Youmouyo'), ('bc', 'Moulding', 'Gomi'),
  ('bc', 'Moulding', 'Ihada'), ('bc', 'Moulding', 'Kake'), ('bc', 'Moulding', 'Kataochi'),
  ('bc', 'Moulding', 'Mikui'), ('bc', 'Moulding', 'Crack'), ('bc', 'Moulding', 'Gas Hole'),
  ('bc', 'Core Making', 'Mejashi'), ('bc', 'Core Making', 'Vinning'), ('bc', 'Core Making', 'Gyakubari'),
  ('bc', 'Core Making', 'Gomi'), ('bc', 'Core Making', 'Togata Tare'), ('bc', 'Core Making', 'Gas Hole'),
  ('bc', 'Finishing', 'Kake'), ('bc', 'Finishing', 'Tsurikomi')
ON CONFLICT (product, line, defect_name) DO NOTHING;

-- Upgrade path for DBs created before the product column existed: the old
-- table has UNIQUE (line, defect_name) and all rows are BC data.
ALTER TABLE defect_lines ADD COLUMN IF NOT EXISTS product TEXT NOT NULL DEFAULT 'bc';
UPDATE defect_lines SET product = 'bc' WHERE product IS NULL OR product = '';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'defect_lines_line_defect_name_key') THEN
    ALTER TABLE defect_lines DROP CONSTRAINT defect_lines_line_defect_name_key;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'defect_lines_product_line_defect_name_key') THEN
    ALTER TABLE defect_lines ADD CONSTRAINT defect_lines_product_line_defect_name_key UNIQUE (product, line, defect_name);
  END IF;
END $$;

-- Current-defect photo per Pareto chart (NG/Repair) x product group (bc/
-- camshaft/crankshaft) x defect type. Live-only: cleared on every shift reset,
-- never archived to history. One photo per bar — a re-upload overwrites it.
CREATE TABLE IF NOT EXISTS defect_photos (
  group_key   TEXT NOT NULL,
  chart_type  TEXT NOT NULL,
  defect_type TEXT NOT NULL DEFAULT '',
  image_data  TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_key, chart_type, defect_type)
);

-- Migration for existing DBs that were created with the old 2-column PK.
ALTER TABLE defect_photos ADD COLUMN IF NOT EXISTS defect_type TEXT NOT NULL DEFAULT '';
DO $$
BEGIN
  -- If the old PK (group_key, chart_type) still exists, replace it with the new 3-column PK.
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'defect_photos_pkey'
    AND contype = 'p'
    AND conrelid = 'defect_photos'::regclass
  ) THEN
    -- Check if PK is still the old 2-column version (by counting key columns)
    IF (SELECT count(*) FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.conname = 'defect_photos_pkey') = 2 THEN
      ALTER TABLE defect_photos DROP CONSTRAINT defect_photos_pkey;
      ALTER TABLE defect_photos ADD PRIMARY KEY (group_key, chart_type, defect_type);
    END IF;
  END IF;
END $$;

-- Shared display layout per page (which Overview panels / pins / tags show),
-- so every screen follows the logged-in user's choice. See lib/displaySettings.ts.
CREATE TABLE IF NOT EXISTS display_settings (
  key       TEXT PRIMARY KEY,
  value     JSONB NOT NULL DEFAULT '{}',
  saved_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Block count at which the Baritori block counter was last reset (the counter
-- shows total produced minus this). See lib/blockCounter.ts.
CREATE TABLE IF NOT EXISTS counter_baselines (
  key       TEXT PRIMARY KEY,
  value     INTEGER NOT NULL DEFAULT 0,
  saved_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO production_state (id, saved_at)
VALUES (1, now())
ON CONFLICT (id) DO NOTHING;
