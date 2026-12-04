CREATE TABLE IF NOT EXISTS enterprise_profiles (
 company_id INTEGER PRIMARY KEY REFERENCES companies(id), ruc TEXT NOT NULL DEFAULT '', industry TEXT NOT NULL DEFAULT 'other', education INTEGER NOT NULL DEFAULT 0 CHECK(education IN (0,1)), revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS enterprise_receivables (
 id TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), cutoff TEXT NOT NULL, digest TEXT NOT NULL, filename TEXT NOT NULL, content_box TEXT NOT NULL, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enterprise_receivables_active ON enterprise_receivables(company_id,cutoff) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_enterprise_receivables_history ON enterprise_receivables(company_id,cutoff DESC,created_at DESC);
