PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS category_settings (
  name        TEXT PRIMARY KEY,
  label       TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  source_name TEXT UNIQUE,
  parent_name TEXT REFERENCES category_settings (name) ON DELETE RESTRICT,
  sort_order  INTEGER NOT NULL CHECK (sort_order >= 0),
  visible     INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
  updated_at  TEXT NOT NULL,
  CHECK (parent_name IS NULL OR parent_name <> name)
);

CREATE INDEX IF NOT EXISTS idx_category_settings_order
  ON category_settings (sort_order, name);

CREATE TABLE IF NOT EXISTS product_category_overrides (
  product_code  TEXT PRIMARY KEY,
  category_name TEXT NOT NULL REFERENCES category_settings (name) ON UPDATE CASCADE ON DELETE RESTRICT,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_category_overrides_category
  ON product_category_overrides (category_name);

CREATE TABLE IF NOT EXISTS review_reports (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  module         TEXT NOT NULL CHECK (module IN ('architecture', 'database', 'api', 'ui', 'data')),
  severity       TEXT NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high')),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'accepted')),
  finding        TEXT NOT NULL CHECK (length(finding) BETWEEN 1 AND 2000),
  recommendation TEXT NOT NULL DEFAULT '' CHECK (length(recommendation) <= 2000),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_reports_status
  ON review_reports (status, updated_at DESC);
