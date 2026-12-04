-- Notification preferences and email delivery (lib/notification-prefs.ts, lib/notification-email.ts, docs/notifications.md).

-- JSON { g: { <group>: { app: 0|1, email: "instant"|"digest"|"off" } }, digest: "daily"|"weekly"|"off", paused: 0|1 }.
-- NULL (or a missing key) means the default for it, so new groups need no backfill.
ALTER TABLE users ADD COLUMN notif_prefs TEXT;
-- When the last unread-notifications digest went out (claimed when queued, so two cron runs can't both send it)
ALTER TABLE users ADD COLUMN digest_sent_at INTEGER NOT NULL DEFAULT 0;

-- Suggestions (lib/suggestions.ts): when the last one went out, and when each kind last did: JSON { <kind>: epoch ms }
ALTER TABLE users ADD COLUMN suggested_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN suggested TEXT;

-- When this notification was last emailed (on its own or in a digest). A newer actor resurfaces it with a later
-- created_at, which makes it eligible again; the same version never goes out twice.
ALTER TABLE notifications ADD COLUMN emailed_at INTEGER;

-- The "your screening closes within a day" reminder went out (cron, lib/notification-events.ts)
ALTER TABLE applications ADD COLUMN reminded_at INTEGER;

-- The digest cron's scan: unread, never-emailed notifications by recency
CREATE INDEX notifications_digest ON notifications(created_at, user_id) WHERE read_at IS NULL AND emailed_at IS NULL;
