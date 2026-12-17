-- Bytes each member uploaded per UTC day (app/api/uploads/route.ts). Caps how much one account can put in R2:
-- the per-minute write limit alone still allows gigabytes a minute of 95 MB videos.
CREATE TABLE upload_usage (
  user_id TEXT NOT NULL,
  day INTEGER NOT NULL, -- days since the Unix epoch, UTC
  bytes INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;
