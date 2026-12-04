import { env } from "cloudflare:workers";
import { QUICK_COUNT, type Actor, type NotificationType } from "./notification-format";
import { digestEmail, notificationEmail } from "./notification-email";
import {
  DIGEST_EVERY,
  emailModeSql,
  emailsInstantly,
  GROUPS,
  groupOf,
  inAppSql,
  INSTANT,
  parsePrefs,
  serializePrefs,
  type Prefs,
} from "./notification-prefs";
import { recipientEmail, sendMail, unsubHeaders, unsubUrl } from "./mailer";
import { sendEach, sendTo } from "./realtime";
import { enqueue } from "./tasks";

export type Notification = {
  id: string;
  type: NotificationType;
  link: string;
  body: string | null;
  at: number;
  read: boolean;
  actors: Actor[]; // newest first, at most 3
  count: number; // everyone who took part
};

type Row = {
  id: string;
  user_id: string;
  type: NotificationType;
  link: string;
  body: string | null;
  created_at: number;
  read_at: number | null;
  count: number;
  actors: string | null;
};

const toNotification = (r: Row): Notification => ({
  id: r.id,
  type: r.type,
  link: r.link,
  body: r.body,
  at: r.created_at,
  read: r.read_at !== null,
  count: r.count,
  actors: r.actors ? JSON.parse(r.actors) : [],
});

// List rows don't carry the badge. The unseen count is one grouped read per recipient batch (below), not a
// correlated COUNT joined onto every notification.
const SELECT = `SELECT n.id, n.user_id, n.type, n.link, n.body, n.created_at, n.read_at,
    (SELECT COUNT(*) FROM notification_actors a WHERE a.notification_id = n.id) AS count,
    (SELECT json_group_array(json_object('id', u.id, 'name', u.name, 'imageUrl', u.image_url))
       FROM (SELECT actor_id FROM notification_actors WHERE notification_id = n.id ORDER BY created_at DESC LIMIT 3) t
       JOIN users u ON u.id = t.actor_id) AS actors
  FROM notifications n`;

/**
 * The badge counts what's both new since they last opened Notifications (notif_seen_at) and still unread, so opening
 * one from the dashboard rail or another tab takes it off the badge everywhere too. Missing users count as 0.
 */
async function unseenByUser(ids: string[]) {
  return new Map([...(await recipients(ids))].map(([id, r]) => [id, r.unseen]));
}

/** Badge count and notification preferences of these recipients, in one read. */
async function recipients(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { unseen: number; prefs: Prefs }>();
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.notif_prefs, COUNT(n.id) AS n FROM users u
     LEFT JOIN notifications n ON n.user_id = u.id AND n.created_at > u.notif_seen_at AND n.read_at IS NULL
     WHERE u.id IN (SELECT value FROM json_each(?)) GROUP BY u.id`,
  )
    .bind(JSON.stringify(unique))
    .all<{ id: string; n: number; notif_prefs: string | null }>();
  return new Map(results.map((r) => [r.id, { unseen: r.n, prefs: parsePrefs(r.notif_prefs) }]));
}

/**
 * Is what the notification announces still true? Checked when a queued delivery lands: the actor may have unliked,
 * unfollowed or withdrawn in the meantime, and a stale message must not resurface it. `to` is the recipient column.
 * ?2 = ref, ?7 = actor. Status changes (app_*, job_closed) are facts at the time they happened.
 */
const STILL: Record<NotificationType, (to: string) => string> = {
  like: () => "EXISTS (SELECT 1 FROM likes WHERE user_id = ?7 AND post_id = ?2)",
  repost: () => "EXISTS (SELECT 1 FROM posts WHERE author_id = ?7 AND repost_of = ?2)",
  comment: () => "EXISTS (SELECT 1 FROM comments WHERE id = ?2)",
  thread: () => "EXISTS (SELECT 1 FROM comments WHERE id = ?2)",
  post: () => "EXISTS (SELECT 1 FROM posts WHERE id = ?2)",
  follow: (to) => `EXISTS (SELECT 1 FROM follows WHERE follower_id = ?7 AND followee_id = ${to})`,
  invite: (to) => `EXISTS (SELECT 1 FROM invitations WHERE from_id = ?7 AND to_id = ${to})`,
  accept: (to) => `EXISTS (SELECT 1 FROM connections WHERE user_id = ?7 AND peer_id = ${to})`,
  mention: () => "(EXISTS (SELECT 1 FROM posts WHERE id = ?2) OR EXISTS (SELECT 1 FROM comments WHERE id = ?2))",
  applicant: () => "EXISTS (SELECT 1 FROM applications WHERE job_id = ?2 AND applicant_id = ?7)",
  job: () => "EXISTS (SELECT 1 FROM jobs WHERE id = ?2)",
  // A status the recruiter has already moved on from (viewed → shortlisted, or a corrected misclick) isn't news
  app_viewed: (to) =>
    `EXISTS (SELECT 1 FROM applications WHERE job_id = ?2 AND applicant_id = ${to} AND status = 'viewed')`,
  app_shortlisted: (to) =>
    `EXISTS (SELECT 1 FROM applications WHERE job_id = ?2 AND applicant_id = ${to} AND status = 'shortlisted')`,
  app_rejected: (to) =>
    `EXISTS (SELECT 1 FROM applications WHERE job_id = ?2 AND applicant_id = ${to} AND status = 'rejected')`,
  screening_done: () =>
    "EXISTS (SELECT 1 FROM interview_sessions WHERE job_id = ?2 AND applicant_id = ?7 AND status IN ('done', 'failed'))",
  interview_due: (to) => `EXISTS (SELECT 1 FROM applications WHERE job_id = ?2 AND applicant_id = ${to})`,
  job_closed: () => "1",
  company_admin: (to) => `EXISTS (SELECT 1 FROM company_admins WHERE company_id = ?2 AND user_id = ${to})`,
  suggestion: () => "1", // checked by lib/suggestions.ts just before
};

// ponytail: a post/job fans out to at most this many followers, in one queue message. Split into chunked
// messages (one per 200) for bigger audiences.
const MAX_RECIPIENTS = 200;

export type Spec = { type: NotificationType; actor: string; ref: string; link: string; body?: string | null };

/**
 * Tell `to` (minus the actor) about something. Queued (lib/tasks.ts), so the write that caused it returns right away
 * and a failed delivery is retried instead of lost. Best effort: a queue hiccup never fails the write.
 */
export async function notifyUsers(to: string[], spec: Spec) {
  const ids = [...new Set(to)].filter((id) => id !== spec.actor).slice(0, MAX_RECIPIENTS);
  if (ids.length)
    await enqueue({ t: "notify", to: ids, spec }).catch((e) => console.error("notifyUsers: enqueue failed", e));
}

/**
 * Queue consumer side: store the notifications, push them live to their open tabs, and queue an email for the ones
 * that get their own (see lib/notification-prefs.ts). Same (type, ref) again from a new actor joins the existing
 * notification; the same actor twice is ignored, so like/unlike spam can't pile up. Idempotent (INSERT OR IGNORE), so
 * a retried message doesn't duplicate anything, and guarded by STILL, so a delivery that lands after the action was
 * undone does nothing. Recipients who turned this group off in-app get nothing (and so no email either).
 */
export async function deliverNotifications(to: string[], s: Spec) {
  const ids = JSON.stringify(to);
  const now = Date.now();
  // ?3 / ?4 are unused by the second statement; one bind list keeps the numbering identical for STILL
  const args = [s.type, s.ref, s.link, s.body ?? null, now, ids, s.actor];
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, ref_id, link, body, created_at)
       SELECT lower(hex(randomblob(16))), value, ?1, ?2, ?3, ?4, ?5 FROM json_each(?6)
       WHERE value IN (SELECT id FROM users WHERE ${inAppSql("notif_prefs", s.type)}) AND ${STILL[s.type]("value")}
         AND ?7 IS NOT NULL`, // D1 rejects a bound parameter the SQL never uses, and some STILL checks don't need the actor
    ).bind(...args),
    env.DB.prepare(
      `INSERT OR IGNORE INTO notification_actors (notification_id, actor_id, created_at)
       SELECT id, ?7, ?5 FROM notifications WHERE type = ?1 AND ref_id = ?2 AND user_id IN (SELECT value FROM json_each(?6))
         AND user_id IN (SELECT id FROM users WHERE ${inAppSql("notif_prefs", s.type)}) AND ${STILL[s.type]("notifications.user_id")}`,
    ).bind(...args),
  ]);
  // Only rows this delivery changed (new, or resurfaced by a new actor: the trigger stamps them with `now`)
  const { results } = await env.DB.prepare(
    `${SELECT} WHERE n.type = ?1 AND n.ref_id = ?2 AND n.user_id IN (SELECT value FROM json_each(?3)) AND n.created_at = ?4`,
  )
    .bind(s.type, s.ref, ids, now)
    .all<Row>();
  const who = await recipients(results.map((r) => r.user_id));
  sendEach(
    results.map((r) => ({
      to: r.user_id,
      event: { t: "notif", n: toNotification(r), unseen: who.get(r.user_id)?.unseen ?? 0 },
    })),
  );
  // Email is escalation, not duplication: queued with a delay, and the task drops it if it was read meanwhile
  const rule = INSTANT[s.type];
  if (!rule) return;
  const due = results.filter((r) => {
    const prefs = who.get(r.user_id)?.prefs;
    return prefs && emailsInstantly(prefs, s.type) && (!rule.maxActors || r.count <= rule.maxActors);
  });
  await Promise.all(
    due.map((r) =>
      enqueue({ t: "email", id: r.id, at: r.created_at }, rule.delay).catch((e) =>
        console.error("email: enqueue failed", e),
      ),
    ),
  );
}

/**
 * The actor undid what a notification announced (unlike, un-repost, unfollow, withdrawn or answered invite): take them
 * off it, drop it when nobody is left, and update the recipient's open tabs. Call after the undo is committed; a delivery
 * still in the queue is stopped by STILL, so the two can't race into a stale notification.
 */
export async function retractNotification(type: NotificationType, actor: string, ref: string, to: string) {
  const [off, gone] = await env.DB.batch<{ id: string; user_id: string }>([
    env.DB.prepare(
      "DELETE FROM notification_actors WHERE actor_id = ?1 AND notification_id = (SELECT id FROM notifications WHERE user_id = ?2 AND type = ?3 AND ref_id = ?4)",
    ).bind(actor, to, type, ref),
    env.DB.prepare(
      `DELETE FROM notifications WHERE user_id = ?1 AND type = ?2 AND ref_id = ?3
         AND NOT EXISTS (SELECT 1 FROM notification_actors WHERE notification_id = notifications.id) RETURNING id, user_id`,
    ).bind(to, type, ref),
  ]);
  if (gone.results.length) return announceRemoved(gone.results);
  if (!off.meta.changes) return; // they weren't on it (never delivered): nothing on screen to change
  const row = await env.DB.prepare(`${SELECT} WHERE n.user_id = ?1 AND n.type = ?2 AND n.ref_id = ?3`)
    .bind(to, type, ref)
    .first<Row>();
  if (row) sendTo(to, { t: "notif", n: toNotification(row), unseen: (await unseenByUser([to])).get(to) ?? 0 });
}

/** Notifications just deleted (`DELETE … RETURNING id, user_id`): remove them from their owners' open tabs, with fresh badge counts. */
export async function announceRemoved(rows: { id: string; user_id: string }[]) {
  if (!rows.length) return;
  const { results } = await env.DB.prepare(
    `SELECT u.id, (SELECT COUNT(*) FROM notifications x WHERE x.user_id = u.id AND x.created_at > u.notif_seen_at AND x.read_at IS NULL) AS n
     FROM users u WHERE u.id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify([...new Set(rows.map((r) => r.user_id))]))
    .all<{ id: string; n: number }>();
  const unseen = new Map(results.map((r) => [r.id, r.n]));
  sendEach(
    rows.map((r) => ({ to: r.user_id, event: { t: "notif-del", id: r.id, unseen: unseen.get(r.user_id) ?? 0 } })),
  );
}

export async function listNotifications(userId: string, cursor?: string) {
  const [at, id] = cursor ? [Number(cursor.split(":")[0]), cursor.split(":")[1]] : [Number.MAX_SAFE_INTEGER, ""];
  const { results } = await env.DB.prepare(
    `${SELECT} WHERE n.user_id = ?1 AND (n.created_at < ?2 OR (n.created_at = ?2 AND n.id < ?3)) ORDER BY n.created_at DESC, n.id DESC LIMIT 31`,
  )
    .bind(userId, at, id)
    .all<Row>();
  const page = results.slice(0, 30);
  const last = page[page.length - 1];
  return {
    items: page.map(toNotification),
    next: results.length > 30 && last ? `${last.created_at}:${last.id}` : null,
  };
}

export async function unseenCount(userId: string) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM notifications x JOIN users me ON me.id = x.user_id WHERE x.user_id = ? AND x.created_at > me.notif_seen_at AND x.read_at IS NULL",
  )
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Who hears about a new post or job: followers, connections first (they're who it's most relevant to), then the newest. */
export async function followersOf(userId: string) {
  const { results } = await env.DB.prepare(
    `SELECT f.follower_id FROM follows f WHERE f.followee_id = ?1
     ORDER BY EXISTS (SELECT 1 FROM connections c WHERE c.user_id = ?1 AND c.peer_id = f.follower_id) DESC, f.created_at DESC LIMIT ?2`,
  )
    .bind(userId, MAX_RECIPIENTS)
    .all<{ follower_id: string }>();
  return results.map((r) => r.follower_id);
}

/** Newest few unread, for the dashboard's quick panel: once opened or cleared there, a notification leaves the rail. */
export async function latestNotifications(userId: string, n = QUICK_COUNT) {
  const { results } = await env.DB.prepare(
    `${SELECT} WHERE n.user_id = ?1 AND n.read_at IS NULL ORDER BY n.created_at DESC, n.id DESC LIMIT ?2`,
  )
    .bind(userId, n)
    .all<Row>();
  return results.map(toNotification);
}

/**
 * Clear the list: "read" drops what has already been opened, "all" everything. Removed live from every open tab and
 * device. A cleared notification comes back only if someone acts again (a new like, a new applicant).
 */
export async function clearNotifications(userId: string, scope: "read" | "all") {
  const { results } = await env.DB.prepare(
    `DELETE FROM notifications WHERE user_id = ? ${scope === "all" ? "" : "AND read_at IS NOT NULL"} RETURNING id, user_id`,
  )
    .bind(userId)
    .all<{ id: string; user_id: string }>();
  await announceRemoved(results);
  return results.length;
}

// ---- Preferences ----

export async function getPrefs(userId: string) {
  const json = await env.DB.prepare("SELECT notif_prefs FROM users WHERE id = ?")
    .bind(userId)
    .first<string | null>("notif_prefs");
  return parsePrefs(json);
}

export async function savePrefs(userId: string, prefs: Prefs) {
  await env.DB.prepare("UPDATE users SET notif_prefs = ? WHERE id = ?").bind(serializePrefs(prefs), userId).run();
}

/** An email's unsubscribe link: a group's emails off, the digest off, or every notification email paused. */
export async function unsubscribe(userId: string, scope: string) {
  const prefs = await getPrefs(userId);
  if (scope === "all") prefs.paused = true;
  else if (scope === "digest") prefs.digest = "off";
  else {
    const group = GROUPS.find((g) => g.key === scope);
    if (!group) return false;
    prefs.groups[group.key].email = "off";
  }
  await savePrefs(userId, prefs);
  return true;
}

// ---- Email ----

type MailRow = Row & { emailed_at: number | null; notif_prefs: string | null; notif_seen_at: number };
const SELECT_MAIL = SELECT.replace(
  " FROM notifications n",
  ", n.emailed_at, u.notif_prefs, u.notif_seen_at FROM notifications n JOIN users u ON u.id = n.user_id",
);

/**
 * Queue task: one notification by email. Sent only if, by now, it's still the version that was queued (a newer actor
 * queued its own, so a burst of applicants is one email), still unread, not yet emailed, still wanted by the member's
 * settings, and (unless it's a decision about them) they haven't opened their notifications since it arrived.
 */
export async function sendNotificationEmail(id: string, at: number) {
  const r = await env.DB.prepare(`${SELECT_MAIL} WHERE n.id = ?`).bind(id).first<MailRow>();
  if (!r || r.created_at !== at || r.read_at !== null || (r.emailed_at ?? 0) >= r.created_at) return "skipped";
  const rule = INSTANT[r.type];
  const prefs = parsePrefs(r.notif_prefs);
  if (!rule || !emailsInstantly(prefs, r.type) || (rule.maxActors && r.count > rule.maxActors)) return "skipped";
  if (!rule.always && r.notif_seen_at >= r.created_at) return "skipped";
  // Claim it first, so a redelivered message can't send twice; released again if the send fails and will be retried
  const claim = await env.DB.prepare(
    "UPDATE notifications SET emailed_at = ?1 WHERE id = ?2 AND created_at = ?3 AND (emailed_at IS NULL OR emailed_at < created_at) RETURNING id",
  )
    .bind(Date.now(), id, at)
    .first();
  if (!claim) return "skipped";
  try {
    const to = await recipientEmail(r.user_id);
    if (!to) return "skipped"; // no verified address: stays claimed, so the digest doesn't try either
    const unsub = await unsubUrl(r.user_id, groupOf(r.type).key);
    const mail = notificationEmail(toNotification(r), to, unsub);
    await sendMail({ to, ...mail, headers: unsubHeaders(unsub), tag: r.type });
    return "sent";
  } catch (e) {
    await env.DB.prepare("UPDATE notifications SET emailed_at = ?1 WHERE id = ?2").bind(r.emailed_at, id).run();
    throw e;
  }
}

/** A notification goes in a digest once it's been unread this long: time to see it in the app first. */
const DIGEST_QUIET = 3_600_000;
/** Members queued per cron run (every 15 minutes). */
const DIGEST_BATCH = 100;

const DIGEST_CADENCE = "COALESCE(json_extract(u.notif_prefs, '$.digest'), 'daily')";
/** Unread, never emailed, older than the quiet period, newer than both the last digest and their last visit, and emailable. */
const DIGESTIBLE = (since: string) =>
  `n.user_id = u.id AND n.read_at IS NULL AND n.emailed_at IS NULL AND n.created_at > MAX(${since}, u.notif_seen_at)
   AND n.created_at < ?1 - ${DIGEST_QUIET} AND ${emailModeSql("u.notif_prefs", "n.type")} <> 'off'`;

/**
 * Cron: queue a digest for everyone it's due for (a day or a week since the last, by their setting) who has something
 * unread to tell them. Claims each by stamping digest_sent_at, so overlapping runs can't queue it twice.
 * ponytail: one indexed scan of recent unread notifications per run; move to per-user schedules past ~10k active members.
 */
export async function queueDigests(now = Date.now()) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.digest_sent_at FROM users u
     WHERE u.id IN (SELECT DISTINCT n.user_id FROM notifications n WHERE n.read_at IS NULL AND n.emailed_at IS NULL
                    AND n.created_at > ?1 - ${DIGEST_EVERY.weekly + DIGEST_QUIET} AND n.created_at < ?1 - ${DIGEST_QUIET})
       AND COALESCE(json_extract(u.notif_prefs, '$.paused'), 0) = 0 AND ${DIGEST_CADENCE} <> 'off'
       AND u.digest_sent_at <= ?1 - CASE ${DIGEST_CADENCE} WHEN 'weekly' THEN ${DIGEST_EVERY.weekly} ELSE ${DIGEST_EVERY.daily} END
       AND EXISTS (SELECT 1 FROM notifications n WHERE ${DIGESTIBLE("u.digest_sent_at")})
     LIMIT ${DIGEST_BATCH}`,
  )
    .bind(now)
    .all<{ id: string; digest_sent_at: number }>();
  if (!results.length) return 0;
  const claimed = await env.DB.batch<{ id: string }>(
    results.map((r) =>
      env.DB.prepare("UPDATE users SET digest_sent_at = ?1 WHERE id = ?2 AND digest_sent_at = ?3 RETURNING id").bind(
        now,
        r.id,
        r.digest_sent_at,
      ),
    ),
  );
  const mine = results.filter((_, i) => claimed[i].results.length);
  await Promise.all(mine.map((r) => enqueue({ t: "digest", userId: r.id, since: r.digest_sent_at })));
  return mine.length;
}

/** Queue task: the digest itself. Everything in it is marked emailed, so it never comes up again. */
export async function sendDigest(userId: string, since: number, now = Date.now()) {
  const { results } = await env.DB.prepare(
    `${SELECT_MAIL} WHERE n.user_id = ?2 AND ${DIGESTIBLE("?3")}
     ORDER BY n.created_at DESC LIMIT 50`,
  )
    .bind(now, userId, since)
    .all<MailRow>();
  if (!results.length) return "skipped";
  const prefs = parsePrefs(results[0].notif_prefs);
  if (prefs.paused || prefs.digest === "off") return "skipped";
  const to = await recipientEmail(userId);
  if (!to) return "skipped";
  const unsub = await unsubUrl(userId, "digest");
  const mail = digestEmail(results.map(toNotification), results.length, to, unsub, prefs.digest);
  await sendMail({ to, ...mail, headers: unsubHeaders(unsub), tag: "digest" });
  await env.DB.prepare(
    "UPDATE notifications SET emailed_at = ?1 WHERE id IN (SELECT value FROM json_each(?2)) AND emailed_at IS NULL",
  )
    .bind(Date.now(), JSON.stringify(results.map((r) => r.id)))
    .run();
  return "sent";
}
