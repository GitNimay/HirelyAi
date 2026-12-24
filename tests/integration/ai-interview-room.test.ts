/**
 * The interview room as it runs: the real InterviewRoom bundled into a local workerd (Miniflare) with real Durable
 * Object storage, D1 and R2. Only the outside world is faked, at the network: Phonic is a WebSocket we script.
 */
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { env } from "cloudflare:workers";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse, WebSocketPair as MfPair } from "miniflare";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { createAiSession } from "@/lib/ai-interview/session";
import { insertInterview, parseInterview } from "@/lib/screening/interview";
import { job, user } from "./factories";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ sendEach: vi.fn(), sendTo: vi.fn(), broadcast: vi.fn() }));

type Msg = Record<string, unknown> & { type?: string; t?: string };

/** One scripted Phonic conversation: what the room sent it, and a way to say things back. */
type Voice = { sent: Msg[]; url: string; say: (m: Msg) => void; close: (code: number) => void };
const voices: Voice[] = [];
let conversations = 0;
let refuse = 0; // conversations to drop as soon as they're configured

function phonic(request: { url: string }) {
  const [theirs, ours] = Object.values(new MfPair());
  ours.accept();
  const voice: Voice = {
    sent: [],
    url: request.url,
    say: (m) => ours.send(JSON.stringify(m)),
    close: (code) => ours.close(code, "test"),
  };
  voices.push(voice);
  ours.addEventListener("message", (e) => {
    const m = JSON.parse(e.data as string) as Msg;
    if (m.type === "audio_chunk") return;
    voice.sent.push(m);
    if (m.type === "config") {
      if (refuse) return (refuse--, voice.close(4501));
      voice.say({ type: "conversation_created", conversation_id: `conv${++conversations}` });
      voice.say({ type: "ready_to_start_conversation" });
    }
  });
  return new MfResponse(null, { status: 101, webSocket: theirs });
}

/** The candidate's page. */
function page(socket: NonNullable<Awaited<ReturnType<Miniflare["dispatchFetch"]>>["webSocket"]>) {
  const got: Msg[] = [];
  let code = 0;
  let audio = 0;
  socket.accept();
  socket.addEventListener("message", (e) => void (typeof e.data === "string" ? got.push(JSON.parse(e.data)) : audio++));
  socket.addEventListener("close", (e) => void (code = e.code));
  return {
    got,
    closed: () => code,
    binary: () => audio,
    send: (m: object) => socket.send(JSON.stringify(m)),
    close: () => socket.close(1000),
    of: (t: string) => got.filter((m) => m.t === t),
    last: (t: string) => got.findLast((m) => m.t === t),
  };
}

const until = <T>(fn: () => T) => vi.waitFor(async () => expect(await fn()).toBeTruthy(), { timeout: 8000 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const latest = () => voices.at(-1)!;

let mf: Miniflare;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "he-room-"));
  cpSync(inject("d1Template"), dir, { recursive: true });
  const bundle = await build({
    stdin: {
      contents: `
        import { InterviewRoom } from "./worker/ai-interview-room";
        export class TestRoom extends InterviewRoom {
          peek() { return { s: this.s, paused: this.paused }; }
          die() { this.ctx.abort("restart"); }
          ring() { return this.alarm(); }
        }
        export default {
          async fetch(request, env) {
            const url = new URL(request.url);
            const id = url.searchParams.get("sid");
            const room = env.INTERVIEW_ROOM.getByName(id);
            if (url.pathname === "/peek") return Response.json(await room.peek());
            if (url.pathname === "/die") return room.die().catch(() => {}).then(() => new Response("ok"));
            if (url.pathname === "/ring") return room.ring().then(() => new Response("ok"));
            const forward = new Request(request);
            forward.headers.set("X-Session-Id", id);
            return room.fetch(forward);
          },
        };`,
      resolveDir: resolve("."),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2024",
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker", "import"],
    external: ["cloudflare:*", "node:*"],
    tsconfig: "tsconfig.json",
    write: false,
    logLevel: "silent",
  });
  const options = convertV4MiniflareOptions({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-09-26",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: { DB: "00000000-0000-0000-0000-000000000000" },
    resourcePersistencePath: join(dir, "v3"),
    r2Buckets: ["MEDIA"],
    queueProducers: { TASKS: "tasks" },
    durableObjects: { INTERVIEW_ROOM: { className: "TestRoom", useSQLite: true } },
    bindings: { PHONIC_API_KEY: "test-phonic-key", BEDROCK_BASE_URL: "https://bedrock.test.invalid/v1" },
    outboundService: (request) =>
      request.url.startsWith("https://api.phonic.ai/")
        ? phonic(request)
        : sleep(1500).then(() => new MfResponse("down", { status: 503 })),
  });
  mf = new Miniflare(options);
  env.DB = (await mf.getD1Database("DB")) as unknown as typeof env.DB;
  env.TASKS = { send: async () => {} } as unknown as typeof env.TASKS;
}, 120_000);

afterAll(async () => {
  await mf?.dispose();
  rmSync(dir, { recursive: true, force: true });
});

/** A signed-in candidate ready to start, with a coding round. */
async function session() {
  const poster = await user();
  const applicant = await user({ name: "Asha Rao" });
  const j = await job(poster);
  const iv = parseInterview({
    screening: "ai",
    aiConfig: JSON.stringify({ phases: [{ id: "resume" }, { id: "coding", minutes: 8 }] }),
    deadline: String(Date.now() + 2 * 86_400_000),
  })!;
  await insertInterview(j, iv).run();
  await createAiSession(j, applicant);
  const id = (await env.DB.prepare("SELECT id FROM interview_sessions WHERE job_id = ?").bind(j).first<string>("id"))!;
  const problem = {
    id: "p1",
    title: "Sum",
    difficulty: "easy",
    statement: "Add the numbers.",
    signature: { reads: [{ ints: ["n"] }], args: ["n"], returns: "int" },
    input: "a list",
    output: "a number",
    constraints: "small",
    visible: [{ name: "one", input: "1", output: "1" }],
    hidden: [{ name: "secret case", input: "SECRET-IN", output: "SECRET-OUT" }],
    ladder: ["SECRET-HINT", "SECRET-CONSTRAINT", "SECRET-SCALE"],
  };
  await env.DB.prepare("UPDATE interview_sessions SET status = 'onboarded', plan = ? WHERE id = ?")
    .bind(JSON.stringify({ claims: [], problems: [problem] }), id)
    .run();
  return id;
}

async function join_(id: string, query = "page=one") {
  const res = await mf.dispatchFetch(`http://room/ws?sid=${id}&${query}`, { headers: { Upgrade: "websocket" } });
  if (!res.webSocket) return { status: res.status } as never;
  return page(res.webSocket);
}
const peek = async (id: string) =>
  (await (await mf.dispatchFetch(`http://room/peek?sid=${id}`)).json()) as {
    s: {
      state: { index: number; used: number; since: number | null; confirm?: { at: number } | null };
      transcript: { role: string; text: string }[];
      code: { language: string; code: string } | null;
    } | null;
    paused: string | null;
  };

/** Candidate connected, interviewer live, having asked `question`. */
async function started(question = "How did you shard it?") {
  const id = await session();
  const tab = await join_(id);
  await until(() => tab.of("stage").some((m) => m.stage === "ready"));
  const voice = latest();
  ask(voice, question);
  await until(async () => (await peek(id)).s?.transcript.length === 1);
  return { id, tab, voice };
}
function ask(voice: Voice, text: string) {
  voice.say({ type: "assistant_started_speaking" });
  voice.say({ type: "audio_chunk", audio: "AAAA", text });
  voice.say({ type: "assistant_finished_speaking" });
}
const hear = (voice: Voice, text: string) => voice.say({ type: "input_text", text });
/** Into the coding round the way a candidate would ask for it: skip, confirm, until the editor opens. */
async function toCoding(id: string, voice: Voice) {
  for (let i = 0; i < 3; i++) {
    const phase = (await peek(id)).s!.state.index;
    hear(voice, "Let's skip this section.");
    await until(async () => (await peek(id)).s?.state.confirm);
    hear(voice, "yes");
    await until(async () => (await peek(id)).s!.state.index > phase);
    if ((await peek(id)).s!.code) return;
  }
}
const sentOf = (voice: Voice, type: string) => voice.sent.filter((m) => m.type === type);
const saved = 3300; // state is batched to storage every 3 s

describe("resuming an interview", () => {
  it("reload mid-question: the same conversation says the question again, and time away isn't charged", async () => {
    const { id, tab, voice } = await started();
    tab.close();
    await until(async () => (await peek(id)).s?.state.since === null);
    const before = (await peek(id)).s!.state.used;
    await sleep(1200);
    const again = await join_(id, "page=two");
    await until(() => sentOf(voice, "say").length === 1);
    expect(sentOf(voice, "say")[0].text).toBe("Welcome back. How did you shard it?");
    expect(sentOf(voice, "config")).toHaveLength(1); // no new conversation, no second greeting
    expect(sentOf(voice, "generate_reply")).toHaveLength(0);
    expect((await peek(id)).s!.state.used).toBe(before);
    again.close();
  });

  it("reload mid-sentence: the rest isn't played to the new page, then the whole question is asked again", async () => {
    const { id, tab, voice } = await started("First question?");
    hear(voice, "An answer");
    voice.say({ type: "assistant_started_speaking" });
    voice.say({ type: "audio_chunk", audio: "AAAA", text: "And what about " });
    await until(() => tab.of("cap").some((m) => m.text === "And what about "));
    tab.close();
    const again = await join_(id, "page=two");
    await until(() => again.of("stage").length);
    expect(sentOf(voice, "say")).toHaveLength(0); // not over the sentence still being spoken
    voice.say({ type: "audio_chunk", audio: "AAAA", text: "failover?" });
    voice.say({ type: "assistant_finished_speaking" });
    await until(() => sentOf(voice, "say").length === 1);
    expect(sentOf(voice, "say")[0].text).toBe("Welcome back. And what about failover?");
    expect(again.binary()).toBe(0);
    again.close();
  });

  it("after the object restarts: code, phase and transcript come back and the clock skipped the gap", async () => {
    const { id, tab, voice } = await started();
    hear(voice, "By user id");
    tab.send({ t: "code", language: "python", code: "print(1)" });
    ask(voice, "What about hot keys?");
    await sleep(saved);
    const before = (await peek(id)).s!;
    await mf.dispatchFetch(`http://room/die?sid=${id}`);
    await sleep(1500);
    const again = await join_(id, "page=one&again=1");
    await until(() => again.of("stage").some((m) => m.stage === "ready"));
    const next = latest();
    expect(next).not.toBe(voice);
    expect(sentOf(next, "config")[0].generate_welcome_message).toBe(false);
    await until(() => sentOf(next, "say").length === 1);
    expect(sentOf(next, "say")[0].text).toBe("Welcome back. What about hot keys?");
    const after = (await peek(id)).s!;
    expect(after.transcript).toEqual(before.transcript);
    expect(after.code).toEqual(before.code);
    expect(after.state.index).toBe(before.state.index);
    // Charged up to the last save, not for the 1.5 s the room was gone
    const spent = after.state.used + (Date.now() - after.state.since!);
    expect(spent).toBeLessThan(before.state.used + (Date.now() - before.state.since!) - 1000);
    // Nothing said is lost for the report: the lines are already in the event log
    const media = (await mf.getR2Bucket("MEDIA")) as unknown as typeof env.MEDIA;
    const logs = await media.list({ prefix: `iv/${id}/events/` });
    const text = (await Promise.all(logs.objects.map(async (o) => (await media.get(o.key))!.text()))).join("");
    expect(text).toContain("What about hot keys?");
    again.close();
  });

  it("answered before dropping: it continues from the answer instead of repeating the question", async () => {
    const { id, tab, voice } = await started();
    hear(voice, "By user id");
    await until(async () => (await peek(id)).s?.transcript.length === 2);
    tab.close();
    const again = await join_(id, "page=two");
    await until(() => sentOf(voice, "generate_reply").length === 1);
    expect(sentOf(voice, "say")).toHaveLength(0);
    again.close();
  });

  it("a test run in flight when the voice conversation is replaced reaches the new one, once", async () => {
    const { id, tab, voice } = await started();
    await toCoding(id, voice);
    voice.say({ type: "tool_call", tool_call_id: "t1", tool_name: "run_tests", parameters: { suite: "hidden" } });
    await until(() => tab.of("running").length);
    voice.close(4501); // Phonic failed: the next conversation never heard of t1
    await until(() => latest() !== voice && sentOf(latest(), "config").length === 1);
    const next = latest();
    await until(() => next.sent.some((m) => String(m.system_message).includes("run_tests call made just before")));
    expect(sentOf(next, "tool_call_output")).toHaveLength(0);
    expect(sentOf(voice, "tool_call_output")).toHaveLength(0);
    tab.close();
  });

  it("a test run finishing while they reload shows up on the new page", async () => {
    const { id, tab, voice } = await started();
    await toCoding(id, voice);
    tab.send({ t: "run" });
    await until(() => tab.of("running").length);
    tab.close();
    const again = await join_(id, "page=two");
    await until(() => again.of("running").length === 1);
    await until(() => again.of("run").length === 1);
    again.close();
  });

  it("an open 'are you sure?' is still answerable after being away", async () => {
    const { id, tab, voice } = await started();
    hear(voice, "Let's skip this section.");
    await until(async () => (await peek(id)).s?.state.confirm);
    ask(voice, "Just to confirm, you want to move on?");
    await until(async () => (await peek(id)).s?.transcript.length === 3);
    const opened = (await peek(id)).s!.state.confirm!.at;
    tab.close();
    await sleep(50);
    const again = await join_(id, "page=two");
    await until(() => sentOf(voice, "say").length === 1);
    expect(sentOf(voice, "say")[0].text).toBe("Welcome back. Just to confirm, you want to move on?");
    expect((await peek(id)).s!.state.confirm!.at).toBeGreaterThan(opened);
    again.close();
  });

  it("back with a proctoring pause: the open question is asked again once it clears", async () => {
    const { id, tab, voice } = await started();
    tab.close();
    const again = await join_(id, "page=two");
    again.send({ t: "integrity", signal: "fullscreen_exit", hard: true });
    await until(() => again.of("paused").length);
    const before = sentOf(voice, "say").length;
    again.send({ t: "integrity", signal: "fullscreen_exit", hard: true, cleared: true });
    await until(() => sentOf(voice, "say").length === before + 1);
    expect(sentOf(voice, "say").at(-1)!.text).toBe("Welcome back. How did you shard it?");
    again.close();
  });

  it("carrying on already: the next question isn't said twice", async () => {
    const { id, tab, voice } = await started();
    voice.say({ type: "user_started_speaking" });
    tab.close();
    const again = await join_(id, "page=two");
    await until(() => again.of("stage").length);
    hear(voice, "By user id");
    voice.say({ type: "user_finished_speaking" });
    ask(voice, "And the hot keys?");
    await until(async () => (await peek(id)).s?.transcript.length === 3);
    await sleep(200);
    expect(sentOf(voice, "say")).toHaveLength(0);
    again.close();
  });

  it("voice failing right after a restart: the retry carries on instead of greeting them as new", async () => {
    const { id } = await started();
    await sleep(saved);
    await mf.dispatchFetch(`http://room/die?sid=${id}`);
    refuse = 1;
    const again = await join_(id, "page=one&again=1");
    await until(() => again.of("stage").some((m) => m.stage === "ready"));
    expect(refuse).toBe(0);
    expect(sentOf(latest(), "config")[0].generate_welcome_message).toBe(false);
    again.close();
  });

  it("an action sent again after a drop is only done once", async () => {
    const { id, tab } = await started();
    tab.send({ t: "code", language: "python", code: "first", n: 1 });
    tab.send({ t: "code", language: "python", code: "repeat", n: 1 });
    tab.send({ t: "ping", n: 1 });
    await until(() => tab.last("pong")?.n === 1);
    expect((await peek(id)).s!.code!.code).toBe("first");
    tab.close();
    // A reloaded page counts from 1 again
    const again = await join_(id, "page=two");
    again.send({ t: "code", language: "python", code: "second", n: 1 });
    await until(async () => (await peek(id)).s!.code!.code === "second");
    again.close();
  });

  it("a second tab takes over; the old one can't take it back by reconnecting, and neither can a stranger's id", async () => {
    const { id, tab } = await started();
    const second = await join_(id, "page=two");
    await until(() => tab.closed() === 4000);
    expect(tab.last("error")?.message).toBe("The interview was opened in another tab.");
    const stale = await join_(id, "page=one&again=1");
    await until(() => stale.closed() === 4000);
    expect(second.closed()).toBe(0);
    second.close();
  });

  it("proctoring: a reload doesn't leave the old pause stuck, and every violation must clear", async () => {
    const { id, tab } = await started();
    tab.send({ t: "integrity", signal: "fullscreen_exit", hard: true });
    await until(async () => (await peek(id)).paused === "fullscreen_exit");
    tab.close();
    const again = await join_(id, "page=two");
    await until(async () => (await peek(id)).paused === null);
    again.send({ t: "integrity", signal: "fullscreen_exit", hard: true });
    again.send({ t: "integrity", signal: "screen_share_stopped", hard: true });
    await until(async () => (await peek(id)).paused === "fullscreen_exit");
    again.send({ t: "integrity", signal: "fullscreen_exit", hard: true, cleared: true });
    await until(async () => (await peek(id)).paused === "screen_share_stopped");
    expect((await peek(id)).s!.state.since).toBeNull();
    again.close();
  });

  it("restores the problem, code and whiteboard state to a reloaded page without anything hidden", async () => {
    const { id, tab, voice } = await started();
    await toCoding(id, voice);
    await until(() => tab.of("problem").length === 1);
    tab.send({ t: "code", problem: "p1", language: "python", code: "print(42)" });
    tab.send({ t: "code", problem: "other", language: "python", code: "stale" }); // for a problem since switched
    await until(async () => (await peek(id)).s?.code?.code === "print(42)");
    tab.close();
    const again = await join_(id, "page=two");
    await until(() => again.of("problem").length === 1);
    expect((again.last("problem")!.code as { code: string }).code).toBe("print(42)");
    expect((await peek(id)).s?.code?.code).toBe("print(42)");
    expect(again.of("board-close")).toHaveLength(1);
    expect(JSON.stringify(again.got)).not.toMatch(/SECRET/);
    again.close();
  });

  it("not back within the grace time: the interview ends with everything said, and can't be rejoined", async () => {
    const { id, tab, voice } = await started();
    hear(voice, "By user id");
    await until(async () => (await peek(id)).s?.transcript.length === 2);
    tab.close();
    await until(async () => (await peek(id)).s?.state.since === null);
    await mf.dispatchFetch(`http://room/ring?sid=${id}`); // the alarm, five minutes on
    const row = await env.DB.prepare("SELECT status, end_reason, transcript FROM interview_sessions WHERE id = ?")
      .bind(id)
      .first<{ status: string; end_reason: string; transcript: string }>();
    expect(row).toMatchObject({ status: "processing", end_reason: "abandoned" });
    expect(row!.transcript).toContain("By user id");
    expect(await join_(id, "page=two")).toEqual({ status: 409 });
  });
});
