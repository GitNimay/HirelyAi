import { env } from "cloudflare:workers";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { addAdmin } from "@/app/company/actions";
import {
  acceptInvite,
  addComment,
  applyToJob,
  connect,
  createPost,
  loadApplicants,
  react,
  setApplicationStatus,
  setJobClosed,
  toggleFollow,
  toggleRepost,
} from "@/app/dashboard/actions";
import { sendMail } from "@/lib/mailer";
import { listNotifications, queueDigests } from "@/lib/notifications";
import type { Task } from "@/lib/tasks";
import { company, companyAdmin, follow, job, post, uid, user } from "./factories";
import { rateLimit, signIn } from "./helpers";
import { runTask } from "@/worker/run-task";

// End to end: the real server actions, their queued messages run through the queue consumer's own dispatch
// (worker/run-task.ts), and what each member ends up with. Only the outside world is faked: who is signed in
// (Clerk), live pushes, analytics, and the email address + send.
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ sendEach: vi.fn(), sendTo: vi.fn(), broadcast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/mailer", async (real) => ({
  ...(await real<typeof import("@/lib/mailer")>()),
  recipientEmail: vi.fn(async (id: string) => `${id}@mail.test`),
  sendMail: vi.fn(async () => "sent"),
}));

/** A queue that keeps messages until drain() hands each to its consumer handler, like the Worker's queue() does. */
function queue() {
  const real = env.TASKS;
  const pending: Task[] = [];
  env.TASKS = { send: vi.fn(async (t: Task) => void pending.push(t)) } as unknown as typeof env.TASKS;
  onTestFinished(() => {
    env.TASKS = real;
  });
  /** Runs everything queued, including what handlers queue themselves (a delivery queues its email). */
  return async function drain() {
    while (pending.length) {
      // Serialized like the real queue (contentType "json"), then the Worker's own consumer dispatch
      await runTask(JSON.parse(JSON.stringify(pending.shift())), 1);
    }
  };
}

/** What a member sees in Notifications: type and who did it, newest first. */
async function inbox(userId: string) {
  const { items } = await listNotifications(userId);
  return items.map((n) => ({ type: n.type, actors: n.actors.map((a) => a.id) }));
}
const types = async (userId: string) => (await inbox(userId)).map((n) => n.type).sort();

/** Emails sent, as recipient → their tags (the notification type). */
function emails() {
  const sent = new Map<string, string[]>();
  for (const [m] of vi.mocked(sendMail).mock.calls) {
    const to = String(m.to).replace("@mail.test", "");
    sent.set(to, [...(sent.get(to) ?? []), String(m.tag)].sort());
  }
  return sent;
}

const handled = async (name: string) => {
  const handle = `${name}-${crypto.randomUUID().slice(0, 6)}`;
  return { id: await user({ handle, name }), handle };
};

describe("every event reaches the right member", () => {
  it("posts: likes, reposts, comments, replies in a thread, mentions and new posts from people you follow", async () => {
    rateLimit("WRITE_LIMIT");
    vi.mocked(sendMail).mockClear();
    const drain = queue();
    const [author, fan, reposter, commenter, follower, mentioned, bystander] = await Promise.all([
      handled("author"),
      handled("fan"),
      handled("reposter"),
      handled("commenter"),
      handled("follower"),
      handled("mentioned"),
      handled("bystander"),
    ]);
    const p = await post(author.id, { body: "Shipping today" });

    signIn(fan.id);
    await react(p, "like");
    signIn(reposter.id);
    await toggleRepost(p);
    signIn(commenter.id);
    await addComment(p, "Congrats!");
    // A second comment: the author hears "commented", the earlier commenter "also commented", the mention "mentioned you"
    signIn(fan.id);
    await addComment(p, `Agreed, @${mentioned.handle} look at this`);

    // A new post from someone you follow; mentioned followers hear it once, as a mention
    await follow(follower.id, author.id);
    await follow(mentioned.id, author.id);
    signIn(author.id);
    const { post: created } = (await createPost({ body: `Thanks @${mentioned.handle}!`, media: [] })) as {
      post: { id: string };
    };
    await drain();

    expect(await inbox(author.id)).toEqual(
      expect.arrayContaining([
        { type: "like", actors: [fan.id] },
        { type: "repost", actors: [reposter.id] },
        // Each comment is its own notice (its text is the news), unlike reactions which group
        { type: "comment", actors: [fan.id] },
        { type: "comment", actors: [commenter.id] },
      ]),
    );
    expect(await types(author.id)).toEqual(["comment", "comment", "like", "repost"]);
    expect(await inbox(commenter.id)).toEqual([{ type: "thread", actors: [fan.id] }]);
    expect(await types(mentioned.id)).toEqual(["mention", "mention"]);
    expect(await inbox(follower.id)).toEqual([{ type: "post", actors: [author.id] }]);
    expect((await listNotifications(follower.id)).items[0].link).toBe(`/dashboard/post/${created.id}`);
    // Nobody hears about their own actions, and a stranger hears nothing
    expect(await types(fan.id)).toEqual([]);
    expect(await types(reposter.id)).toEqual([]);
    expect(await types(bystander.id)).toEqual([]);

    // Email: mentions right away; likes, reposts, comments and posts wait for the summary
    expect(emails().get(mentioned.id)).toEqual(["mention", "mention"]);
    expect(emails().get(author.id)).toBeUndefined();
    expect(emails().get(follower.id)).toBeUndefined();

    // A day later, still unread: the cron's summary carries the rest, once, to each member it concerns
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    vi.mocked(sendMail).mockClear();
    await queueDigests();
    await drain();
    expect(emails().get(author.id)).toEqual(["digest"]);
    expect(emails().get(commenter.id)).toEqual(["digest"]);
    expect(emails().get(follower.id)).toEqual(["digest"]);
    // Mentions were already emailed, so there's nothing new to summarize for them
    expect(emails().get(mentioned.id)).toBeUndefined();
    expect(emails().get(bystander.id)).toBeUndefined();
    const summary = vi.mocked(sendMail).mock.calls.find(([m]) => m.to === `${author.id}@mail.test`)![0];
    expect(summary.html).toMatch(/reacted to your post|liked your post/);
    expect(summary.html).toContain("reposted your post");
    expect(summary.html).toContain("commented on your post");
  });

  it("network: follows, invitations and accepted invitations", async () => {
    rateLimit("WRITE_LIMIT");
    vi.mocked(sendMail).mockClear();
    const drain = queue();
    const [ada, bo, cy] = [await user(), await user(), await user()];

    signIn(ada);
    await toggleFollow(bo);
    await connect(cy);
    await drain();
    expect(await types(bo)).toEqual(["follow"]);
    expect(await inbox(cy)).toEqual([{ type: "invite", actors: [ada] }]);

    signIn(cy);
    await acceptInvite(ada);
    await drain();
    expect(await inbox(ada)).toEqual([{ type: "accept", actors: [cy] }]);

    // Invitations and acceptances are emailed right away; a follow waits for the summary
    expect(emails().get(cy)).toEqual(["invite"]);
    expect(emails().get(ada)).toEqual(["accept"]);
    expect(emails().get(bo)).toBeUndefined();
  });

  it("jobs: applied, viewed, shortlisted, not selected and closed, each to the right side", async () => {
    rateLimit("WRITE_LIMIT");
    vi.mocked(sendMail).mockClear();
    const drain = queue();
    const [poster, applicant, other, bystander] = [await user(), await user(), await user(), await user()];
    const jobId = await job(poster, { title: "Platform Engineer" });
    for (const id of [applicant, other])
      await env.DB.prepare("INSERT INTO resumes (user_id, data, updated_at) VALUES (?, '{}', ?)")
        .bind(id, Date.now())
        .run();

    signIn(applicant);
    expect(await applyToJob(jobId, { email: `${applicant}@mail.test` })).toMatchObject({ job: { id: jobId } });
    signIn(other);
    await applyToJob(jobId, { email: `${other}@mail.test` });
    await drain();
    // One grouped notice for the poster, naming both
    expect(await inbox(poster)).toEqual([{ type: "applicant", actors: [other, applicant] }]);

    signIn(poster);
    await loadApplicants(jobId);
    await drain();
    expect(await types(applicant)).toEqual(["app_viewed"]);

    await setApplicationStatus(jobId, applicant, "shortlisted");
    await setApplicationStatus(jobId, other, "shortlisted");
    // A changed mind replaces the earlier decision instead of piling up
    await setApplicationStatus(jobId, other, "rejected");
    await setJobClosed(jobId, true);
    await drain();

    // The decision replaces "viewed": the application has one current status, so one notice about it
    expect(await types(applicant)).toEqual(["app_shortlisted", "job_closed"]);
    expect(await types(other)).toEqual(["app_rejected", "job_closed"]);
    expect(await types(poster)).toEqual(["applicant"]);
    expect(await types(bystander)).toEqual([]);

    // Decisions are always emailed; the superseded "shortlisted" is not. New applicants reach the poster by email too.
    expect(emails().get(applicant)).toEqual(["app_shortlisted"]);
    expect(emails().get(other)).toEqual(["app_rejected"]);
    expect(emails().get(poster)).toEqual(["applicant"]);
  });

  it("company pages: being made an admin", async () => {
    rateLimit("WRITE_LIMIT");
    vi.mocked(sendMail).mockClear();
    const drain = queue();
    const owner = await user();
    const added = await handled("admin");
    const co = await company(owner, { name: `Acme ${uid("x")}` });
    await companyAdmin(co, owner);

    signIn(owner);
    expect(await addAdmin(co, added.handle)).toEqual({ ok: true });
    await drain();

    expect(await inbox(added.id)).toEqual([{ type: "company_admin", actors: [owner] }]);
    expect(emails().get(added.id)).toEqual(["company_admin"]);
    expect(await types(owner)).toEqual([]);
  });
});
