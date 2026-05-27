CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  repo_id TEXT,
  layer TEXT NOT NULL,
  props JSON NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS edges (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  src TEXT NOT NULL,
  dst TEXT NOT NULL,
  confidence TEXT NOT NULL,
  source TEXT NOT NULL,
  evidence JSON NOT NULL DEFAULT '[]',
  score REAL NOT NULL DEFAULT 0.5,
  repo_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_edges_src ON edges(src);
CREATE INDEX IF NOT EXISTS idx_edges_dst ON edges(dst);
CREATE INDEX IF NOT EXISTS idx_edges_type ON edges(type);
