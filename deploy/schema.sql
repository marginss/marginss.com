CREATE TABLE IF NOT EXISTS token_snapshots (
  year INTEGER PRIMARY KEY,
  captured_at INTEGER NOT NULL,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot))
);
