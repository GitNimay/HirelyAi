import { createClerkClient, type User } from "@clerk/backend";
import { env } from "cloudflare:workers";
import { slugify } from "./profile-fields";

/** Someone as seen by one viewer: mutual connections and "follows you" are relative to that viewer. */
export type Person = {
  id: string;
  name: string;
  imageUrl: string | null;
  coverUrl?: string | null; // profile banner, shown on suggestion cards
  headline: string | null;
  handle: string | null;
  bio: string | null; // first 120 chars, enough for a one-line summary
  mutual: number;
  followsYou: boolean;
  at: number; // when invited / connected; 0 for suggestions
};
export type Counts = { connections: number; following: number; followers: number };
export type Network = {
  received: Person[];
  sent: Person[];
  connections: Person[];
  suggestions: Person[];
  counts: Counts;
};

type Row = {
  id: string;
  name: string;
  image_url: string | null;
  cover_key: string | null;
  headline: string | null;
  handle: string | null;
  bio: string | null;
  mutual: number;
  follows_you: number;
  at: number;
};

const toPerson = (r: Row): Person => ({
  id: r.id,
  name: r.name,
  imageUrl: r.image_url,
  coverUrl: r.cover_key ? `/api/media/${r.cover_key}` : null,
  headline: r.headline,
  handle: r.handle,
  bio: r.bio,
  mutual: r.mutual,
  followsYou: !!r.follows_you,
  at: r.at ?? 0,
});

// ?1 is always the viewer
const PERSON_BASE = `u.id, u.name, u.image_url, u.cover_key, u.headline, u.handle, substr(u.bio, 1, 120) AS bio,
  EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.followee_id = ?1) AS follows_you`;
const PERSON = `${PERSON_BASE},
  (SELECT COUNT(*) FROM connections a JOIN connections b ON b.user_id = u.id AND b.peer_id = a.peer_id WHERE a.user_id = ?1) AS mutual`;

/** Mutuals for everyone the viewer could be looking at, one grouped pass. Same count as the correlated PERSON subquery. */
const MUTUALS = `WITH m AS (SELECT b.peer_id AS id, COUNT(*) AS n FROM connections a JOIN connections b ON b.user_id = a.peer_id WHERE a.user_id = ?1 GROUP BY b.peer_id)`;

/** The viewer's connections. */
const CONNECTIONS = `
  ${MUTUALS}
  SELECT ${PERSON_BASE}, COALESCE(m.n, 0) AS mutual, c.created_at AS at
  FROM connections c JOIN users u ON u.id = c.peer_id LEFT JOIN m ON m.id = c.peer_id
  WHERE c.user_id = ?1 ORDER BY c.created_at DESC LIMIT 500`;

// Kept by triggers (migrations/0015_network_counts.sql). Always one row, zeros when the member has no users row yet.
const COUNTS = `SELECT COALESCE(u.connection_count, 0) AS connections, COALESCE(u.following_count, 0) AS following, COALESCE(u.follower_count, 0) AS followers
  FROM (SELECT 1) LEFT JOIN users u ON u.id = ?1`;

const suggestExclude = (id: string) => `${id} <> ?1
    AND ${id} NOT IN (SELECT peer_id FROM connections WHERE user_id = ?1)
    AND ${id} NOT IN (SELECT to_id FROM invitations WHERE from_id = ?1)
    AND ${id} NOT IN (SELECT from_id FROM invitations WHERE to_id = ?1)
    AND ${id} NOT IN (SELECT peer_id FROM suggestion_dismissals WHERE user_id = ?1)`;

/**
 * People you may know: friends-of-friends, then follow edges, then people whose posts you engaged with.
 * Weight 0 used to be `UNION ALL SELECT id, 0 FROM users` (a full scan on every load). Those rows only
 * make the list when fewer than 24 scored people qualify, so the fill runs only then.
 * Ties: GROUP BY u.id plus ORDER BY weight, updated_at is id order (SQLite's sort is stable). The fill says so.
 * ponytail: precompute per user (Queues/cron) once the scored edges themselves get large.
 */
const SUGGEST_SCORED = `
  SELECT ${PERSON}, 0 AS at FROM (
    SELECT c2.peer_id AS id, 10.0 AS w FROM connections c1 JOIN connections c2 ON c2.user_id = c1.peer_id WHERE c1.user_id = ?1
    -- one term for both follow directions: D1 allows at most 5 terms in a compound SELECT
    UNION ALL SELECT IIF(followee_id = ?1, follower_id, followee_id), IIF(followee_id = ?1, 5.0, 3.0) FROM follows WHERE followee_id = ?1 OR follower_id = ?1
    UNION ALL SELECT p.author_id, 2.0 FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.author_id = ?1
    UNION ALL SELECT p.author_id, 1.0 FROM likes l JOIN posts p ON p.id = l.post_id WHERE l.user_id = ?1
  ) s JOIN users u ON u.id = s.id
  WHERE ${suggestExclude("s.id")}
  GROUP BY u.id ORDER BY SUM(s.w) DESC, u.updated_at DESC, u.id ASC LIMIT 24`;

const SUGGEST_FILL = `
  SELECT ${PERSON}, 0 AS at FROM users u
  WHERE ${suggestExclude("u.id")}
    AND u.id NOT IN (SELECT value FROM json_each(?2))
  ORDER BY u.updated_at DESC, u.id ASC LIMIT ?3`;

export async function getNetwork(viewerId: string): Promise<Network> {
  const [received, sent, connections, suggestions, counts] = await env.DB.batch<Row | Counts>([
    env.DB.prepare(
      `${MUTUALS}
       SELECT ${PERSON_BASE}, COALESCE(m.n, 0) AS mutual, i.created_at AS at
       FROM invitations i JOIN users u ON u.id = i.from_id LEFT JOIN m ON m.id = u.id
       WHERE i.to_id = ?1 ORDER BY i.created_at DESC LIMIT 100`,
    ).bind(viewerId),
    env.DB.prepare(
      `${MUTUALS}
       SELECT ${PERSON_BASE}, COALESCE(m.n, 0) AS mutual, i.created_at AS at
       FROM invitations i JOIN users u ON u.id = i.to_id LEFT JOIN m ON m.id = u.id
       WHERE i.from_id = ?1 ORDER BY i.created_at DESC LIMIT 100`,
    ).bind(viewerId),
    // ponytail: first 500 connections only; page this when someone gets there
    env.DB.prepare(CONNECTIONS).bind(viewerId),
    env.DB.prepare(SUGGEST_SCORED).bind(viewerId),
    env.DB.prepare(COUNTS).bind(viewerId),
  ]);
  const people = (r: { results: unknown[] }) => (r.results as Row[]).map(toPerson);
  let suggested = suggestions.results as Row[];
  if (suggested.length < 24) {
    const { results } = await env.DB.prepare(SUGGEST_FILL)
      .bind(viewerId, JSON.stringify(suggested.map((r) => r.id)), 24 - suggested.length)
      .all<Row>();
    suggested = suggested.concat(results);
  }
  return {
    received: people(received),
    sent: people(sent),
    connections: people(connections),
    suggestions: suggested.map(toPerson),
    counts: counts.results[0] as Counts,
  };
}

/** `id` as seen by `viewerId`, plus the viewer's own counts. */
export async function getPersonAndCounts(viewerId: string, id: string) {
  const [person, counts] = await env.DB.batch<Row | Counts>([
    env.DB.prepare(
      `SELECT ${PERSON}, COALESCE(
        (SELECT created_at FROM connections WHERE user_id = ?1 AND peer_id = u.id),
        (SELECT created_at FROM invitations WHERE (from_id = ?1 AND to_id = u.id) OR (from_id = u.id AND to_id = ?1)), 0) AS at
      FROM users u WHERE u.id = ?2`,
    ).bind(viewerId, id),
    env.DB.prepare(COUNTS).bind(viewerId),
  ]);
  const row = person.results[0] as Row | undefined;
  return { person: row && toPerson(row), counts: counts.results[0] as Counts };
}

/** People whose name or headline matches, name prefix matches first, then by mutual connections. */
export async function searchPeople(viewerId: string, query: string) {
  const q = query.trim().slice(0, 64).replace(/[!%_]/g, "!$&"); // escape LIKE wildcards
  if (!q) return [];
  const { results } = await env.DB.prepare(
    `${MUTUALS}
     SELECT ${PERSON_BASE}, COALESCE(m.n, 0) AS mutual, 0 AS at FROM users u
     LEFT JOIN m ON m.id = u.id
     WHERE u.id <> ?1 AND (u.name LIKE ?2 ESCAPE '!' OR u.headline LIKE ?2 ESCAPE '!')
     ORDER BY u.name LIKE ?3 ESCAPE '!' DESC, mutual DESC, u.name LIMIT 20`,
  )
    .bind(viewerId, `%${q}%`, `${q}%`)
    .all<Row>();
  return results.map(toPerson);
}

type Profile = { id: string; name: string; imageUrl: string | null; headline: string | null; joinedAt: number };

export const profileOf = (u: User): Profile => ({
  id: u.id,
  name: u.fullName || u.username || "Member",
  imageUrl: u.imageUrl ?? null,
  headline: typeof u.publicMetadata?.headline === "string" ? u.publicMetadata.headline : null,
  joinedAt: u.createdAt,
});

/**
 * Clerk is only the starting point: once a member edits their profile here (custom = 1) D1 owns name, photo and headline.
 * Second statement gives everyone a clean /in/<handle> (name slug, plus 4 id characters only if it's taken) and a joined date.
 * No-op writes when nothing changed.
 */
const upsert = (u: Profile) =>
  env.DB.prepare(
    `INSERT INTO users (id, name, image_url, headline, joined_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?6, ?5)
     ON CONFLICT (id) DO UPDATE SET name = ?2, image_url = ?3, headline = ?4, updated_at = ?5
     WHERE custom = 0 AND (name IS NOT ?2 OR image_url IS NOT ?3 OR headline IS NOT ?4)`,
  ).bind(u.id, u.name, u.imageUrl, u.headline, Date.now(), u.joinedAt);

const assign = (u: Profile) =>
  env.DB.prepare(
    `UPDATE users SET handle = COALESCE(handle, ?2 || CASE WHEN EXISTS (SELECT 1 FROM users WHERE handle = ?2) THEN '-' || lower(substr(id, -4)) ELSE '' END),
       joined_at = COALESCE(joined_at, ?3)
     WHERE id = ?1 AND (handle IS NULL OR joined_at IS NULL)`,
  ).bind(u.id, slugify(u.name), u.joinedAt);

export const syncStatements = (u: Profile) => [upsert(u), assign(u)];

/**
 * Cron: copy every Clerk member into D1 so People you may know and search cover the whole platform,
 * including people who signed up but never opened the app since (members who do open it are synced on page load).
 * Recently created or updated 100 members every 15 min (older ones were copied by earlier runs); keeps the cron inside its CPU budget.
 * ponytail: swap for a Clerk `user.created/updated` webhook when more than 100 members change within 15 minutes.
 */
export async function syncDirectory() {
  try {
    const clerk = createClerkClient({
      secretKey: env.CLERK_SECRET_KEY,
      publishableKey: env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    });
    const { data } = await clerk.users.getUserList({ limit: 100, orderBy: "-updated_at" });
    // Handles are only (re)assigned for members that lack one, which keeps the batch near one statement per member
    const { results } = await env.DB.prepare(
      "SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?)) AND handle IS NOT NULL AND joined_at IS NOT NULL",
    )
      .bind(JSON.stringify(data.map((u) => u.id)))
      .all<{ id: string }>();
    const done = new Set(results.map((r) => r.id));
    if (data.length)
      await env.DB.batch(
        data.flatMap((u) => {
          const p = profileOf(u);
          return done.has(p.id) ? [upsert(p)] : [upsert(p), assign(p)];
        }),
      );
  } catch (e) {
    console.error("syncDirectory failed", e); // next cron run retries; the app works with what D1 has
  }
}

export type FollowDir = "followers" | "following";
/** A row in a followers / following list, plus whether the viewer follows them. */
export type FollowPerson = Person & { iFollow: boolean };
const FOLLOW_PAGE = 50;

/** Who follows `userId` (followers) or whom they follow (following), newest first. Cursor = rows already seen. */
export async function listFollows(viewerId: string, userId: string, dir: FollowDir, cursor?: string) {
  const offset = Number(cursor) || 0;
  const [them, owner] = dir === "followers" ? ["f.follower_id", "f.followee_id"] : ["f.followee_id", "f.follower_id"];
  const { results } = await env.DB.prepare(
    `SELECT ${PERSON}, f.created_at AS at, EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = ?1 AND x.followee_id = u.id) AS i_follow
     FROM follows f JOIN users u ON u.id = ${them}
     WHERE ${owner} = ?2 ORDER BY f.created_at DESC LIMIT ${FOLLOW_PAGE} OFFSET ?3`,
  )
    .bind(viewerId, userId, offset)
    .all<Row & { i_follow: number }>();
  const people: FollowPerson[] = results.map((r) => ({ ...toPerson(r), iFollow: !!r.i_follow }));
  return { people, next: results.length === FOLLOW_PAGE ? String(offset + FOLLOW_PAGE) : null };
}
