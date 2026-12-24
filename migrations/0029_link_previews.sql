-- What a web page says about itself (Open Graph), read once and shared by every post that links to it (lib/unfurl.ts)
CREATE TABLE link_previews (
  url         TEXT PRIMARY KEY,   -- normalized, without #fragment (lib/links.ts cardUrl)
  title       TEXT NOT NULL,
  description TEXT,
  image_key   TEXT,               -- our copy in R2: links/<uuid>
  fetched_at  INTEGER NOT NULL    -- epoch ms
) WITHOUT ROWID;

-- The link shown as a card under the post. NULL: none, or its author removed the card
ALTER TABLE posts ADD COLUMN link_url TEXT;
