import { env } from "cloudflare:workers";
import { inAppSql } from "./notification-prefs";
import { announceRemoved, deliverNotifications } from "./notifications";

/**
 * Suggestions: an occasional in-app nudge toward the next useful thing (a headline, a first post, a few connections),
 * the way LinkedIn and X prompt new members. Only in the app, never by email, and rationed so they stay welcome:
 * - checked when the member is here (the dashboard), never pushed to someone who's away
 * - at most one every SUGGEST_EVERY, and the same kind at most once per REPEAT_AFTER
 * - not in a member's first day (onboarding already asked for the basics)
 * - withdrawn as soon as it's done (they posted, so "share your first post" disappears)
 * - off entirely with the "Suggestions" switch in Settings → Notifications
 */

const DAY = 86_400_000;
export const SUGGEST_EVERY = 3 * DAY;
export const REPEAT_AFTER = 30 * DAY;
const GRACE = DAY;

export type Kind = "headline" | "connect" | "first_post" | "apply" | "companies";

/** In priority order. `when`: SQL, true while the suggestion applies to member `u`. */
export const RULES: { kind: Kind; when: string; link: string }[] = [
  { kind: "headline", when: "(u.headline IS NULL OR trim(u.headline) = '')", link: "/settings/profile" },
  { kind: "connect", when: "u.connection_count < 3", link: "/dashboard/network" },
  { kind: "first_post", when: "NOT EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id)", link: "/dashboard" },
  {
    kind: "apply",
    when: `NOT EXISTS (SELECT 1 FROM applications a WHERE a.applicant_id = u.id)
           AND EXISTS (SELECT 1 FROM jobs j WHERE j.closed_at IS NULL AND j.poster_id <> u.id)`,
    link: "/dashboard/jobs",
  },
  {
    kind: "companies",
    when: "NOT EXISTS (SELECT 1 FROM company_follows f WHERE f.user_id = u.id) AND EXISTS (SELECT 1 FROM companies)",
    link: "/dashboard/companies",
  },
];

/**
 * Someone they'd likely want to connect with, to put a face on the "connect" nudge: most mutual connections, then
 * the most followed. Never someone they're connected to, have an invitation with, or dismissed from suggestions.
 */
const PERSON = `SELECT p.id FROM users p WHERE p.id <> ?1
  AND NOT EXISTS (SELECT 1 FROM connections c WHERE c.user_id = ?1 AND c.peer_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM invitations i WHERE (i.from_id = ?1 AND i.to_id = p.id) OR (i.from_id = p.id AND i.to_id = ?1))
  AND NOT EXISTS (SELECT 1 FROM suggestion_dismissals d WHERE d.user_id = ?1 AND d.peer_id = p.id)
  ORDER BY (SELECT COUNT(*) FROM connections a JOIN connections b ON b.peer_id = a.peer_id AND b.user_id = p.id WHERE a.user_id = ?1) DESC,
    p.follower_count DESC LIMIT 1`;

/**
 * Run after a dashboard page is served (waitUntil). Withdraws suggestions that no longer apply, then, if one is due,
 * sends the most useful one that applies. Returns the kind sent, if any.
 */
export async function suggest(userId: string, now = Date.now()): Promise<Kind | null> {
  const [gone, read] = await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM notifications WHERE user_id = ?1 AND type = 'suggestion'
         AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = ?1 AND CASE ref_id ${RULES.map((r) => `WHEN '${r.kind}' THEN (${r.when})`).join(" ")} ELSE 0 END)
       RETURNING id, user_id`,
    ).bind(userId),
    env.DB.prepare(
      `SELECT u.suggested_at, u.suggested, COALESCE(u.joined_at, 0) AS joined_at, ${inAppSql("u.notif_prefs", "suggestion")} AS on_,
         ${RULES.map((r) => `(${r.when}) AS ${r.kind}`).join(", ")}
       FROM users u WHERE u.id = ?1`,
    ).bind(userId),
  ]);
  await announceRemoved(gone.results as { id: string; user_id: string }[]);
  const u = read.results[0] as
    | ({ suggested_at: number; suggested: string | null; joined_at: number; on_: number } & Record<Kind, number>)
    | undefined;
  if (!u || !u.on_ || now - u.suggested_at < SUGGEST_EVERY || now - u.joined_at < GRACE) return null;
  const last = (() => {
    try {
      return (JSON.parse(u.suggested ?? "{}") ?? {}) as Partial<Record<Kind, number>>;
    } catch {
      return {};
    }
  })();
  const rule = RULES.find((r) => u[r.kind] && now - (last[r.kind] ?? 0) >= REPEAT_AFTER);
  if (!rule) return null;
  // Claim the slot first: two tabs loading at once must not both send one
  const claimed = await env.DB.prepare(
    `UPDATE users SET suggested_at = ?1, suggested = json_set(COALESCE(suggested, '{}'), '$.${rule.kind}', ?1)
     WHERE id = ?2 AND suggested_at = ?3 RETURNING id`,
  )
    .bind(now, userId, u.suggested_at)
    .first();
  if (!claimed) return null;
  const person = rule.kind === "connect" ? await env.DB.prepare(PERSON).bind(userId).first<string>("id") : null;
  // An older copy (cleared or not) would make this one a no-op: same recipient, type, ref and actor
  const old = await env.DB.prepare(
    "DELETE FROM notifications WHERE user_id = ? AND type = 'suggestion' AND ref_id = ? RETURNING id, user_id",
  )
    .bind(userId, rule.kind)
    .all<{ id: string; user_id: string }>();
  await announceRemoved(old.results);
  // The member themself is the actor (their avatar on the row), or the person the "connect" tip is about
  await deliverNotifications([userId], {
    type: "suggestion",
    actor: person ?? userId,
    ref: rule.kind,
    link: rule.link,
    body: rule.kind,
  });
  return rule.kind;
}
