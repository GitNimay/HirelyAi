-- Reads that sorted or scanned without an index they could walk (perf pass).

-- People-you-may-know cold-start fill: ORDER BY updated_at DESC, id
CREATE INDEX IF NOT EXISTS users_updated ON users(updated_at DESC, id);

-- Empty company search: most followed, then name
CREATE INDEX IF NOT EXISTS companies_popular ON companies(follower_count DESC, name);

-- A company page's open jobs
CREATE INDEX IF NOT EXISTS jobs_company_open ON jobs(company_id, created_at DESC) WHERE company_id IS NOT NULL AND closed_at IS NULL;

-- Profile post count: personal posts only (company_id IS NULL)
CREATE INDEX IF NOT EXISTS posts_author_personal ON posts(author_id) WHERE company_id IS NULL;

-- Job search filters on open listings
CREATE INDEX IF NOT EXISTS jobs_open_workplace ON jobs(workplace, created_at DESC, id DESC) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS jobs_open_type ON jobs(type, created_at DESC, id DESC) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS jobs_open_level ON jobs(level, created_at DESC, id DESC) WHERE closed_at IS NULL;
