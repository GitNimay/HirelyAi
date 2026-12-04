import { env } from "cloudflare:workers";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { addComment, deleteComment, editComment, loadComments } from "@/app/dashboard/actions";
import { comment, post, row, user } from "./factories";
import { rateLimit, signIn } from "./helpers";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
// Analytics reads the opt-out cookie, which only exists inside a request
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

/** No Durable Objects locally: live pushes go nowhere. */
function fakeHub() {
  const real = env.FEED_HUB;
  const hub = { getByName: () => ({ broadcast: vi.fn().mockResolvedValue(undefined) }) };
  (env as unknown as Record<string, unknown>).FEED_HUB = hub;
  onTestFinished(() => {
    (env as unknown as Record<string, unknown>).FEED_HUB = real;
  });
}

const notify = (userId: string, ref: string, type = "comment") =>
  env.DB.prepare("INSERT INTO notifications (id, user_id, type, ref_id, link, created_at) VALUES (?, ?, ?, ?, '/x', ?)")
    .bind(crypto.randomUUID(), userId, type, ref, Date.now())
    .run();

describe("comments", () => {
  it("lets only the author edit, and stamps the edit", async () => {
    const [me, other] = [await user(), await user()];
    const c = await comment(await post(other), me, "First take");
    rateLimit("WRITE_LIMIT");

    signIn(other);
    expect(await editComment(c, "Hijacked")).toEqual({ error: "Comment not found" });

    signIn(me);
    const res = await editComment(c, "  Second take  ");
    expect(res).toMatchObject({ body: "Second take" });
    expect(await row("SELECT body, edited_at FROM comments WHERE id = ?", c)).toMatchObject({
      body: "Second take",
      edited_at: expect.any(Number),
    });
  });

  it("deletes only your own comment, its notifications and its count", async () => {
    fakeHub();
    rateLimit("WRITE_LIMIT");
    const [me, author] = [await user(), await user()];
    const p = await post(author);
    const c = await comment(p, me);
    await notify(author, c);

    signIn(author);
    await expect(deleteComment(c)).rejects.toThrow("Not found");
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE ref_id = ?", c)).toEqual({ n: 1 });

    signIn(me);
    await deleteComment(c);
    expect(await row("SELECT id FROM comments WHERE id = ?", c)).toBeNull();
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE ref_id = ?", c)).toEqual({ n: 0 });
    expect(await row("SELECT comment_count FROM posts WHERE id = ?", p)).toEqual({ comment_count: 0 });
  });

  it("refuses an empty edit and leaves the comment as it was", async () => {
    rateLimit("WRITE_LIMIT");
    const me = await user();
    const c = await comment(await post(me), me, "Keep me");
    signIn(me);

    expect(await editComment(c, "   ")).toEqual({ error: "Comment is empty" });
    expect(await row("SELECT body, edited_at FROM comments WHERE id = ?", c)).toEqual({
      body: "Keep me",
      edited_at: null,
    });
  });

  it("loads comments with the author's headline and when they were edited", async () => {
    rateLimit("WRITE_LIMIT");
    const me = await user();
    const p = await post(me);
    const untouched = await comment(p, me, "Untouched");
    const edited = await comment(p, me, "Before");
    await env.DB.prepare("UPDATE users SET headline = 'Staff Engineer' WHERE id = ?").bind(me).run();
    signIn(me);
    await editComment(edited, "After");

    const list = await loadComments(p);
    expect(list.map((c) => [c.id, c.body, c.editedAt === null])).toEqual([
      [untouched, "Untouched", true],
      [edited, "After", false],
    ]);
    expect(list[0].author.headline).toBe("Staff Engineer");
  });

  it("only clears the deleted comment's notifications, not the rest of the thread", async () => {
    fakeHub();
    rateLimit("WRITE_LIMIT");
    const [me, other, author] = [await user(), await user(), await user()];
    const p = await post(author);
    const mine = await comment(p, me);
    const theirs = await comment(p, other);
    await notify(author, mine);
    await notify(me, theirs, "thread");
    await notify(author, theirs);

    signIn(me);
    await deleteComment(mine);
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE ref_id = ?", mine)).toEqual({ n: 0 });
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE ref_id = ?", theirs)).toEqual({ n: 2 });
    expect(await row("SELECT comment_count FROM posts WHERE id = ?", p)).toEqual({ comment_count: 1 });
  });
});

/** Captures queued tasks for one test. */
function fakeQueue() {
  const real = env.TASKS;
  const send = vi.fn().mockResolvedValue(undefined);
  env.TASKS = { send } as unknown as typeof env.TASKS;
  onTestFinished(() => {
    env.TASKS = real;
  });
  return () => send.mock.calls.map(([t]) => t).filter((t) => t.t === "notify");
}

describe("comment notifications", () => {
  it("gives each person one notice: a mention beats 'commented' and 'also commented'", async () => {
    fakeHub();
    rateLimit("WRITE_LIMIT");
    const tasks = fakeQueue();
    const handle = (n: string) => `${n}-${crypto.randomUUID().slice(0, 6)}`;
    const [authorHandle, earlierHandle] = [handle("author"), handle("earlier")];
    const [me, author, earlier, quiet] = [
      await user(),
      await user({ handle: authorHandle }),
      await user({ handle: earlierHandle }),
      await user(),
    ];
    const p = await post(author);
    await comment(p, earlier);
    await comment(p, quiet);

    signIn(me);
    await addComment(p, `@${authorHandle} @${earlierHandle} what do you think?`);

    const byType = Object.fromEntries(tasks().map((t) => [t.spec.type, t.to]));
    expect(byType.mention?.sort()).toEqual([author, earlier].sort());
    expect(byType.comment).toBeUndefined();
    expect(byType.thread).toEqual([quiet]);
  });

  it("removes mention notices with the comment", async () => {
    fakeHub();
    rateLimit("WRITE_LIMIT");
    const [me, ada] = [await user(), await user()];
    const c = await comment(await post(me), me);
    await notify(ada, c, "mention");
    signIn(me);
    await deleteComment(c);
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE ref_id = ?", c)).toEqual({ n: 0 });
  });
});
