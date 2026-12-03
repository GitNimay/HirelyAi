import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getNetwork, searchPeople } from "@/lib/network";
import { uid } from "./factories";

// The suggestion and mutual rewrites must return the same rows as the straightforward queries they replaced.

const run = (sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run();

const member = (id: string, name: string, updatedAt: number, headline: string | null = null) =>
  run("INSERT INTO users (id, name, headline, updated_at) VALUES (?, ?, ?, ?)", id, name, headline, updatedAt);

const link = async (a: string, b: string, at = 1) => {
  await run("INSERT INTO connections (user_id, peer_id, created_at) VALUES (?, ?, ?)", a, b, at);
  await run("INSERT INTO connections (user_id, peer_id, created_at) VALUES (?, ?, ?)", b, a, at);
};

const PERSON = `u.id, u.name,
  (SELECT COUNT(*) FROM connections a JOIN connections b ON b.user_id = u.id AND b.peer_id = a.peer_id WHERE a.user_id = ?1) AS mutual,
  EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.followee_id = ?1) AS follows_you`;

/** The old suggestions query: scored edges plus every user at weight 0, one sort. */
const OLD_SUGGESTIONS = `
  SELECT ${PERSON} FROM (
    SELECT c2.peer_id AS id, 10.0 AS w FROM connections c1 JOIN connections c2 ON c2.user_id = c1.peer_id WHERE c1.user_id = ?1
    UNION ALL SELECT IIF(followee_id = ?1, follower_id, followee_id), IIF(followee_id = ?1, 5.0, 3.0) FROM follows WHERE followee_id = ?1 OR follower_id = ?1
    UNION ALL SELECT p.author_id, 2.0 FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.author_id = ?1
    UNION ALL SELECT p.author_id, 1.0 FROM likes l JOIN posts p ON p.id = l.post_id WHERE l.user_id = ?1
    UNION ALL SELECT id, 0.0 FROM users
  ) s JOIN users u ON u.id = s.id
  WHERE s.id <> ?1
    AND s.id NOT IN (SELECT peer_id FROM connections WHERE user_id = ?1)
    AND s.id NOT IN (SELECT to_id FROM invitations WHERE from_id = ?1)
    AND s.id NOT IN (SELECT from_id FROM invitations WHERE to_id = ?1)
    AND s.id NOT IN (SELECT peer_id FROM suggestion_dismissals WHERE user_id = ?1)
  GROUP BY u.id ORDER BY SUM(s.w) DESC, u.updated_at DESC LIMIT 24`;

const shown = (people: { id: string; mutual: number; followsYou: boolean }[]) =>
  people.map((p) => [p.id, p.mutual, p.followsYou]);

describe("suggestion order", () => {
  it("matches the full-users query, including weight-0 ties and a full scored page", async () => {
    const me = uid("me");
    await member(me, "Me", 1);

    // Direct connections are excluded even when they would score.
    const friend = uid("fr");
    await member(friend, "Friend", 9_000);
    await link(me, friend);

    // Friends of that friend, inserted so row order is not id order. Same weight, mixed updated_at.
    const fof: string[] = [];
    for (const n of [3, 1, 4, 2, 8, 6, 5, 7]) {
      const id = uid(`f${n}`);
      fof.push(id);
      await member(id, `Fof ${n}`, n === 3 || n === 1 ? 100 : 50 + n);
      await link(friend, id);
    }

    // One person stacks every scored edge (10 + 5 + 2 + 1) and follows the viewer.
    const hot = uid("hot");
    await member(hot, "Hot", 40);
    await link(friend, hot);
    await run("INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)", hot, me, 1);
    const post = uid("post");
    await run("INSERT INTO posts (id, author_id, body, created_at) VALUES (?, ?, '', 1)", post, hot);
    await run(
      "INSERT INTO comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, 'x', 1)",
      uid("c"),
      post,
      me,
    );
    await run("INSERT INTO likes (user_id, post_id, created_at) VALUES (?, ?, 1)", me, post);

    // Follow edges that are not also friends-of-friends.
    const followed = uid("out");
    const followsMe = uid("in");
    await member(followed, "Followed", 30);
    await member(followsMe, "Follower", 30);
    await run("INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)", me, followed, 1);
    await run("INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)", followsMe, me, 1);

    // Excluded despite a recent updated_at.
    const invOut = uid("sent");
    const invIn = uid("recv");
    const dismissed = uid("hide");
    await member(invOut, "Sent", 8_000);
    await member(invIn, "Recv", 8_000);
    await member(dismissed, "Hidden", 8_000);
    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, 1)", me, invOut);
    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, 1)", invIn, me);
    await run("INSERT INTO suggestion_dismissals (user_id, peer_id, created_at) VALUES (?, ?, 1)", me, dismissed);

    // Weight 0, one updated_at, inserted out of id order. The tie-break is id, not insert order.
    const coldBase = uid("cold");
    const coldIds = ["a", "b", "m", "z"].map((s) => `${coldBase}_${s}`);
    for (const id of [coldIds[3], coldIds[2], coldIds[1], coldIds[0]]) await member(id, id, 10);

    const { suggestions } = await getNetwork(me);
    const { results } = await env.DB.prepare(OLD_SUGGESTIONS)
      .bind(me)
      .all<{ id: string; mutual: number; follows_you: number }>();

    expect(suggestions.length).toBeLessThanOrEqual(24);
    expect(shown(suggestions)).toEqual(results.map((r) => [r.id, r.mutual, !!r.follows_you]));
    for (const id of [me, friend, invOut, invIn, dismissed]) expect(suggestions.map((s) => s.id)).not.toContain(id);
    const cold = suggestions.map((s) => s.id).filter((id) => coldIds.includes(id));
    expect(cold).toEqual(coldIds);

    // A second viewer whose scored set already fills the page: newer weight-0 members stay off it.
    const busy = uid("busy");
    await member(busy, "Busy", 1);
    const gate = uid("gate");
    await member(gate, "Gate", 1);
    await link(busy, gate);
    const ranked: string[] = [];
    for (let n = 0; n < 30; n++) {
      const id = uid(`r${String(n).padStart(2, "0")}`);
      ranked.push(id);
      await member(id, id, 1_000 - (n % 5));
      await link(gate, id);
    }
    const newer = uid("new");
    await member(newer, "Newer", 9_000);

    const busyNet = await getNetwork(busy);
    const busyRef = await env.DB.prepare(OLD_SUGGESTIONS)
      .bind(busy)
      .all<{ id: string; mutual: number; follows_you: number }>();
    expect(shown(busyNet.suggestions)).toEqual(busyRef.results.map((r) => [r.id, r.mutual, !!r.follows_you]));
    expect(busyNet.suggestions).toHaveLength(24);
    expect(busyNet.suggestions.map((s) => s.id)).not.toContain(newer);
    expect(ranked.length).toBe(30);
  });
});

describe("mutual counts", () => {
  it("matches a correlated count for search and both invitation lists", async () => {
    const me = uid("viewer");
    await member(me, "Viewer", 1);
    const [a, b] = [uid("a"), uid("b")];
    await member(a, "A", 1);
    await member(b, "B", 1);
    await link(me, a);
    await link(me, b);

    const tag = uid("tag").replace(/_/g, "");
    const prefix = uid("pre");
    const high = uid("high");
    const low = uid("low");
    const byHeadline = uid("head");
    await member(prefix, `${tag} Middle`, 1);
    await member(high, `Alpha ${tag}`, 1);
    await member(low, `Zeta ${tag}`, 1);
    await member(byHeadline, "No name hit", 1, `works at ${tag}`);
    await link(high, a);
    await link(high, b);
    await link(low, a);
    await link(prefix, a); // mutual, but a name prefix outranks mutual
    await run("INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, 1)", high, me);

    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, ?)", high, me, 20);
    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, ?)", low, me, 10);
    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, ?)", me, prefix, 5);
    await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, ?)", me, byHeadline, 4);

    const found = await searchPeople(me, tag);
    const q = tag.replace(/[!%_]/g, "!$&");
    const { results: refPeople } = await env.DB.prepare(
      `SELECT u.id,
         (SELECT COUNT(*) FROM connections a JOIN connections b ON b.user_id = u.id AND b.peer_id = a.peer_id WHERE a.user_id = ?1) AS mutual
       FROM users u
       WHERE u.id <> ?1 AND (u.name LIKE ?2 ESCAPE '!' OR u.headline LIKE ?2 ESCAPE '!')
       ORDER BY u.name LIKE ?3 ESCAPE '!' DESC, mutual DESC, u.name LIMIT 20`,
    )
      .bind(me, `%${q}%`, `${q}%`)
      .all<{ id: string; mutual: number }>();
    expect(found.map((p) => [p.id, p.mutual])).toEqual(refPeople.map((r) => [r.id, r.mutual]));
    expect(found.map((p) => p.id)).toEqual([prefix, high, low, byHeadline]);
    expect(found.find((p) => p.id === high)?.followsYou).toBe(true);

    const net = await getNetwork(me);
    const mutualOf = (id: string) =>
      env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM connections a JOIN connections b ON b.user_id = u.id AND b.peer_id = a.peer_id WHERE a.user_id = ?1) AS n
         FROM users u WHERE u.id = ?2`,
      )
        .bind(me, id)
        .first<number>("n");
    expect(net.received.map((p) => p.id)).toEqual([high, low]);
    expect(net.sent.map((p) => p.id)).toEqual([prefix, byHeadline]);
    expect(net.received.map((p) => p.mutual)).toEqual([await mutualOf(high), await mutualOf(low)]);
    expect(net.sent.map((p) => p.mutual)).toEqual([await mutualOf(prefix), await mutualOf(byHeadline)]);
    expect(net.connections.map((p) => [p.id, p.mutual]).sort()).toEqual(
      [
        [a, await mutualOf(a)],
        [b, await mutualOf(b)],
      ].sort(),
    );
  });
});
