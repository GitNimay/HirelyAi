import { env } from "cloudflare:workers";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { GET, POST } from "@/app/api/email/unsubscribe/route";
import { recipientEmail, sendMail, unsubUrl } from "@/lib/mailer";
import { applicationMoved, notifyMentions, remindScreenings, screeningDone } from "@/lib/notification-events";
import { defaultPrefs, serializePrefs } from "@/lib/notification-prefs";
import {
  deliverNotifications,
  getPrefs,
  listNotifications,
  queueDigests,
  savePrefs,
  sendDigest,
  sendNotificationEmail,
  unseenCount,
  type Spec,
} from "@/lib/notifications";
import { suggest } from "@/lib/suggestions";
import { comment, follow, job, post, row, uid, user } from "./factories";

vi.mock("@/lib/realtime", () => ({ sendEach: vi.fn(), sendTo: vi.fn(), broadcast: vi.fn() }));
// Clerk (the address) and Resend (the send) are the boundaries faked here; tokens and templates are real
vi.mock("@/lib/mailer", async (real) => ({
  ...(await real<typeof import("@/lib/mailer")>()),
  recipientEmail: vi.fn(async () => "member@mail.test"),
  sendMail: vi.fn(async () => "sent"),
}));

const HOUR = 3_600_000;

/** Fake queue for one test: returns the send spy (tasks and their delay). */
function fakeQueue() {
  const real = env.TASKS;
  const send = vi.fn().mockResolvedValue(undefined);
  env.TASKS = { send } as unknown as typeof env.TASKS;
  onTestFinished(() => {
    env.TASKS = real;
  });
  return send;
}
const emailTasks = (send: ReturnType<typeof fakeQueue>) =>
  send.mock.calls.filter(([t]) => t.t === "email").map(([t, o]) => ({ ...t, delay: o?.delaySeconds }));

const run = (sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run();

async function invite(from: string, to: string) {
  await run("INSERT INTO invitations (from_id, to_id, created_at) VALUES (?, ?, ?)", from, to, Date.now());
  const spec: Spec = { type: "invite", actor: from, ref: from, link: "/dashboard/network" };
  return spec;
}

async function apply(jobId: string, applicant: string, at = Date.now()) {
  await run(
    "INSERT INTO applications (job_id, applicant_id, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    jobId,
    applicant,
    `${applicant}@mail.test`,
    at,
    at,
  );
}

const notif = (userId: string, type: string) =>
  row<{ id: string; created_at: number; emailed_at: number | null; read_at: number | null }>(
    "SELECT id, created_at, emailed_at, read_at FROM notifications WHERE user_id = ? AND type = ?",
    userId,
    type,
  );

describe("preferences", () => {
  it("stores nothing for a group the member turned off in the app", async () => {
    const [me, fan] = [await user(), await user()];
    const p = defaultPrefs();
    p.groups.followers.app = false;
    await savePrefs(me, p);
    await follow(fan, me);
    await deliverNotifications([me], { type: "follow", actor: fan, ref: "", link: "/" });
    expect((await listNotifications(me)).items).toEqual([]);
  });

  it("round-trips through the users row", async () => {
    const me = await user();
    const p = defaultPrefs();
    p.digest = "weekly";
    await savePrefs(me, p);
    expect(await getPrefs(me)).toEqual(p);
  });
});

describe("instant emails", () => {
  it("queues one, delayed, for an invitation", async () => {
    const send = fakeQueue();
    const [me, ada] = [await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = await notif(me, "invite");
    expect(emailTasks(send)).toEqual([{ t: "email", id: n!.id, at: n!.created_at, delay: 900 }]);
  });

  it("doesn't queue one for social activity that waits for the summary", async () => {
    const send = fakeQueue();
    const [me, fan] = [await user(), await user()];
    await follow(fan, me);
    await deliverNotifications([me], { type: "follow", actor: fan, ref: "", link: "/" });
    expect(emailTasks(send)).toEqual([]);
  });

  it("stops emailing applicants one by one after the third, like Indeed", async () => {
    const send = fakeQueue();
    const poster = await user();
    const jobId = await job(poster);
    for (let i = 0; i < 4; i++) {
      const a = await user();
      await apply(jobId, a);
      await deliverNotifications([poster], { type: "applicant", actor: a, ref: jobId, link: "/", body: "Engineer" });
    }
    expect(emailTasks(send)).toHaveLength(3);
  });

  it("sends a queued email that's still unread, once", async () => {
    fakeQueue();
    const [me, ada] = [await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = (await notif(me, "invite"))!;

    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("sent");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "member@mail.test",
        subject: expect.stringContaining("wants to connect"),
        headers: expect.objectContaining({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }),
      }),
    );
    expect((await notif(me, "invite"))!.emailed_at).not.toBeNull();
    // A redelivered queue message sends nothing more
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("skipped");
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("drops the email when it was read, or seen in the app, before it was due", async () => {
    fakeQueue();
    const [me, ada, bo] = [await user(), await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = (await notif(me, "invite"))!;
    await run("UPDATE notifications SET read_at = ? WHERE id = ?", Date.now(), n.id);
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("skipped");

    const other = await user();
    await deliverNotifications([other], await invite(bo, other));
    const m = (await notif(other, "invite"))!;
    await run("UPDATE users SET notif_seen_at = ? WHERE id = ?", m.created_at + 1, other);
    expect(await sendNotificationEmail(m.id, m.created_at)).toBe("skipped");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("still emails a decision about their application even if they've seen it", async () => {
    fakeQueue();
    const [poster, me] = [await user(), await user()];
    const jobId = await job(poster, { title: "Designer" });
    await apply(jobId, me);
    await applicationMoved(poster, jobId, me, "rejected");
    // notifyUsers queued it; deliver as the queue consumer would
    await run("UPDATE applications SET status = 'rejected' WHERE job_id = ? AND applicant_id = ?", jobId, me);
    await deliverNotifications([me], { type: "app_rejected", actor: poster, ref: jobId, link: "/", body: "Designer" });
    const n = (await notif(me, "app_rejected"))!;
    await run("UPDATE users SET notif_seen_at = ? WHERE id = ?", n.created_at + 1, me);
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("sent");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "An update on your application for Designer" }),
    );
  });

  it("is superseded by a newer version: a burst of activity is one email", async () => {
    fakeQueue();
    const poster = await user();
    const jobId = await job(poster);
    const [a, b] = [await user(), await user()];
    await apply(jobId, a);
    await deliverNotifications([poster], { type: "applicant", actor: a, ref: jobId, link: "/", body: "Engineer" });
    const first = (await notif(poster, "applicant"))!;
    await new Promise((r) => setTimeout(r, 2));
    await apply(jobId, b);
    await deliverNotifications([poster], { type: "applicant", actor: b, ref: jobId, link: "/", body: "Engineer" });
    const second = (await notif(poster, "applicant"))!;
    expect(await sendNotificationEmail(first.id, first.created_at)).toBe("skipped");
    expect(await sendNotificationEmail(second.id, second.created_at)).toBe("sent");
  });

  it("respects a change of heart: email turned off after it was queued", async () => {
    fakeQueue();
    const [me, ada] = [await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = (await notif(me, "invite"))!;
    await run("UPDATE users SET notif_prefs = ? WHERE id = ?", serializePrefs({ ...defaultPrefs(), paused: true }), me);
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("skipped");
  });

  it("releases its claim when sending fails, so the retry can send", async () => {
    fakeQueue();
    const [me, ada] = [await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = (await notif(me, "invite"))!;
    vi.mocked(sendMail).mockRejectedValueOnce(new Error("resend 503"));
    await expect(sendNotificationEmail(n.id, n.created_at)).rejects.toThrow("resend 503");
    expect((await notif(me, "invite"))!.emailed_at).toBeNull();
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("sent");
  });

  it("skips a member without a verified address", async () => {
    fakeQueue();
    const [me, ada] = [await user(), await user()];
    await deliverNotifications([me], await invite(ada, me));
    const n = (await notif(me, "invite"))!;
    vi.mocked(recipientEmail).mockResolvedValueOnce(null);
    expect(await sendNotificationEmail(n.id, n.created_at)).toBe("skipped");
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("digest", () => {
  /** A member with `n` follow notifications delivered `ago` ms before `now`. */
  async function unread(n: number, now: number, ago = 2 * HOUR) {
    const me = await user();
    for (let i = 0; i < n; i++) {
      const fan = await user();
      await follow(fan, me);
      await deliverNotifications([me], { type: "follow", actor: fan, ref: "", link: "/" });
    }
    await run("UPDATE notifications SET created_at = ? WHERE user_id = ?", now - ago, me);
    return me;
  }

  it("queues a digest once per day for members with something unread, and sends it", async () => {
    const send = fakeQueue();
    const now = Date.now();
    const me = await unread(2, now);

    await queueDigests(now);
    const task = send.mock.calls.map(([t]) => t).find((t) => t.t === "digest" && t.userId === me);
    expect(task).toEqual({ t: "digest", userId: me, since: 0 });
    expect(await row("SELECT digest_sent_at AS at FROM users WHERE id = ?", me)).toEqual({ at: now });

    // The next run (15 minutes later) doesn't queue it again
    send.mockClear();
    await queueDigests(now + 15 * 60_000);
    expect(send.mock.calls.some(([t]) => t.userId === me)).toBe(false);

    expect(await sendDigest(me, 0, now)).toBe("sent");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: expect.stringMatching(/ and User .* started following you$/), tag: "digest" }),
    );
    expect(await row("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND emailed_at IS NULL", me)).toEqual({
      n: 0,
    });
  });

  it("waits an hour, so there's time to see it in the app first", async () => {
    const send = fakeQueue();
    const now = Date.now();
    const me = await unread(1, now, 10 * 60_000);
    await queueDigests(now);
    expect(send.mock.calls.some(([t]) => t.userId === me)).toBe(false);
  });

  it("skips members who opened their notifications, paused emails or turned the summary off", async () => {
    const send = fakeQueue();
    const now = Date.now();
    const seen = await unread(1, now);
    await run("UPDATE users SET notif_seen_at = ? WHERE id = ?", now - HOUR, seen);
    const paused = await unread(1, now);
    await savePrefs(paused, { ...defaultPrefs(), paused: true });
    const off = await unread(1, now);
    await savePrefs(off, { ...defaultPrefs(), digest: "off" });
    const muted = await unread(1, now);
    const p = defaultPrefs();
    p.groups.followers.email = "off";
    await savePrefs(muted, p);

    await queueDigests(now);
    const queued = send.mock.calls.map(([t]) => t.userId);
    for (const id of [seen, paused, off, muted]) expect(queued).not.toContain(id);
  });

  it("is weekly for members who chose weekly", async () => {
    const send = fakeQueue();
    const now = Date.now();
    const me = await unread(1, now);
    await savePrefs(me, { ...defaultPrefs(), digest: "weekly" });
    await run("UPDATE users SET digest_sent_at = ? WHERE id = ?", now - 3 * 86_400_000, me);
    await queueDigests(now);
    expect(send.mock.calls.some(([t]) => t.userId === me)).toBe(false);
  });
});

describe("delivery of types with no actor check", () => {
  // Regression: D1 rejects a statement with a bound parameter it never uses. These types' freshness checks don't use
  // the actor (?7), so every delivery failed and went to the dead-letter queue.
  it.each(["job_closed", "app_viewed"] as const)("delivers %s", async (type) => {
    fakeQueue();
    const [poster, me] = [await user(), await user()];
    const jobId = await job(poster);
    await apply(jobId, me);
    await run("UPDATE applications SET status = 'viewed' WHERE job_id = ? AND applicant_id = ?", jobId, me);
    await deliverNotifications([me], { type, actor: poster, ref: jobId, link: "/", body: "Engineer" });
    expect((await listNotifications(me)).items.map((n) => n.type)).toEqual([type]);
  });
});

describe("application status", () => {
  it("withdraws an earlier status notice that's no longer true", async () => {
    const send = fakeQueue();
    const [poster, me] = [await user(), await user()];
    const jobId = await job(poster);
    await apply(jobId, me);
    await run("UPDATE applications SET status = 'rejected' WHERE job_id = ? AND applicant_id = ?", jobId, me);
    await deliverNotifications([me], { type: "app_rejected", actor: poster, ref: jobId, link: "/", body: "Engineer" });
    expect(await notif(me, "app_rejected")).not.toBeNull();

    // The recruiter meant to shortlist
    await run("UPDATE applications SET status = 'shortlisted' WHERE job_id = ? AND applicant_id = ?", jobId, me);
    await applicationMoved(poster, jobId, me, "shortlisted");
    expect(await notif(me, "app_rejected")).toBeNull();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ t: "notify", to: [me], spec: expect.objectContaining({ type: "app_shortlisted" }) }),
      { contentType: "json" },
    );
  });

  it("drops a queued status notice the recruiter already changed", async () => {
    fakeQueue();
    const [poster, me] = [await user(), await user()];
    const jobId = await job(poster);
    await apply(jobId, me);
    await run("UPDATE applications SET status = 'shortlisted' WHERE job_id = ? AND applicant_id = ?", jobId, me);
    await deliverNotifications([me], { type: "app_rejected", actor: poster, ref: jobId, link: "/", body: "Engineer" });
    expect(await notif(me, "app_rejected")).toBeNull();
  });
});

describe("screenings", () => {
  it("tells the poster when a candidate's screening is graded", async () => {
    const send = fakeQueue();
    const [poster, me] = [await user(), await user()];
    const jobId = await job(poster, { title: "Designer" });
    await screeningDone(jobId, me);
    expect(send).toHaveBeenCalledWith(
      {
        t: "notify",
        to: [poster],
        spec: expect.objectContaining({ type: "screening_done", actor: me, ref: jobId, body: "Designer" }),
      },
      { contentType: "json" },
    );
  });

  it("reminds candidates who haven't taken a screening that closes within a day, once", async () => {
    const send = fakeQueue();
    const now = Date.now();
    const poster = await user();
    const jobId = await job(poster, { title: "Designer" });
    await run(
      "INSERT INTO interviews (job_id, slug, password, questions, deadline, created_at) VALUES (?, ?, 'x', '[]', ?, 0)",
      jobId,
      uid("iv").replace("_", "").toLowerCase(),
      now + 12 * HOUR,
    );
    const [waiting, done, fresh] = [await user(), await user(), await user()];
    await apply(jobId, waiting, now - 2 * HOUR);
    await apply(jobId, done, now - 2 * HOUR);
    await apply(jobId, fresh, now - 60_000);
    await run(
      "INSERT INTO interview_sessions (id, job_id, applicant_id, status, created_at) VALUES (?, ?, ?, 'done', ?)",
      uid("s"),
      jobId,
      done,
      now,
    );

    expect(await remindScreenings(now)).toBe(1);
    expect(send).toHaveBeenCalledWith(
      { t: "notify", to: [waiting], spec: expect.objectContaining({ type: "interview_due", ref: jobId }) },
      { contentType: "json" },
    );
    expect(await remindScreenings(now + 15 * 60_000)).toBe(0);
  });
});

describe("mentions", () => {
  it("notifies the members whose handles are mentioned, not the author or unknown handles", async () => {
    const send = fakeQueue();
    const author = await user({ handle: uid("me").toLowerCase().replace("_", "-") });
    const handle = uid("ada").toLowerCase().replace("_", "-");
    const ada = await user({ handle });
    const ids = await notifyMentions(author, `Thanks @${handle} and @nobody-here`, "p1", "/dashboard/post/p1");
    expect(ids).toEqual([ada]);
    expect(send).toHaveBeenCalledWith(
      { t: "notify", to: [ada], spec: expect.objectContaining({ type: "mention", actor: author, ref: "p1" }) },
      { contentType: "json" },
    );
  });

  it("delivers only while the post or comment still exists", async () => {
    fakeQueue();
    const [author, ada] = [await user(), await user()];
    const postId = await post(author);
    const commentId = await comment(postId, author);
    await deliverNotifications([ada], { type: "mention", actor: author, ref: commentId, link: "/", body: "hi" });
    await deliverNotifications([ada], { type: "mention", actor: author, ref: "gone", link: "/", body: "hi" });
    expect((await listNotifications(ada)).items.map((n) => n.type)).toEqual(["mention"]);
  });
});

describe("badge", () => {
  it("counts only what's new and still unread, so reading one anywhere lowers it", async () => {
    fakeQueue();
    const [me, a, b] = [await user(), await user(), await user()];
    await deliverNotifications([me], await invite(a, me));
    await deliverNotifications([me], await invite(b, me));
    expect(await unseenCount(me)).toBe(2);
    const [first] = (await listNotifications(me)).items;
    await run("UPDATE notifications SET read_at = ? WHERE id = ?", Date.now(), first.id);
    expect(await unseenCount(me)).toBe(1);
  });
});

describe("suggestions", () => {
  const DAY = 86_400_000;
  async function member() {
    const me = await user();
    await run(
      "UPDATE users SET joined_at = ?, headline = 'Engineer', connection_count = 5 WHERE id = ?",
      Date.now() - 5 * DAY,
      me,
    );
    return me;
  }

  it("suggests a first post to someone who hasn't posted, then rests", async () => {
    fakeQueue();
    const me = await member();
    const now = Date.now();
    expect(await suggest(me, now)).toBe("first_post");
    const { items } = await listNotifications(me);
    expect(items).toMatchObject([{ type: "suggestion", body: "first_post", link: "/dashboard" }]);
    // Rationed: nothing more for three days
    expect(await suggest(me, now + DAY)).toBeNull();
  });

  it("takes the suggestion back once it's done", async () => {
    fakeQueue();
    const me = await member();
    await suggest(me);
    await post(me);
    await suggest(me);
    expect((await listNotifications(me)).items).toEqual([]);
  });

  it("leaves brand-new members and members who turned suggestions off alone", async () => {
    fakeQueue();
    const fresh = await user();
    await run("UPDATE users SET joined_at = ? WHERE id = ?", Date.now(), fresh);
    expect(await suggest(fresh)).toBeNull();
    const off = await member();
    const p = defaultPrefs();
    p.groups.suggestions.app = false;
    await savePrefs(off, p);
    expect(await suggest(off)).toBeNull();
  });

  it("never sends an email for one", async () => {
    const send = fakeQueue();
    const me = await member();
    await suggest(me);
    expect(emailTasks(send)).toEqual([]);
  });
});

describe("unsubscribe links", () => {
  it("asks before acting on a click, and acts on the one-click POST", async () => {
    const me = await user();
    const url = await unsubUrl(me, "invitations");
    const page = await GET(new Request(url));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<form method="post"');
    expect((await getPrefs(me)).groups.invitations.email).toBe("instant");

    const res = await POST(new Request(url, { method: "POST", body: "List-Unsubscribe=One-Click" }));
    expect(res.status).toBe(200);
    expect((await getPrefs(me)).groups.invitations.email).toBe("off");
  });

  it("pauses everything or stops the summary", async () => {
    const me = await user();
    await POST(new Request(await unsubUrl(me, "digest"), { method: "POST" }));
    expect((await getPrefs(me)).digest).toBe("off");
    await POST(new Request(await unsubUrl(me, "all"), { method: "POST" }));
    expect((await getPrefs(me)).paused).toBe(true);
  });

  it("rejects a tampered link", async () => {
    const me = await user();
    const url = new URL(await unsubUrl(me, "comments"));
    url.searchParams.set("s", "all");
    expect((await POST(new Request(url, { method: "POST" }))).status).toBe(400);
    expect((await getPrefs(me)).paused).toBe(false);
  });
});
