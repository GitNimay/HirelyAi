import { Buffer } from "node:buffer";
import { DurableObject } from "cloudflare:workers";
import { capture } from "../lib/analytics";
import {
  bookkeep,
  checkpoint,
  describeBoard,
  finishAi,
  markLive,
  roomContext,
  textTurn,
  type RoomContext,
} from "../lib/ai-interview/session";
import {
  advance,
  answerDue,
  applyBookkeeping,
  applyTool,
  canWake,
  enumsFor,
  heard,
  initState,
  isOver,
  answerConfirm,
  CONFIRM_MS,
  openConfirm,
  pause,
  PHASES,
  phaseBrief,
  phaseOf,
  phonicTool,
  run,
  requestIntent,
  NEW_QUESTION_NOTE,
  steer,
  systemPrompt,
  tick,
  timeLeft,
  toolsFor,
  untrusted,
  validateCall,
  WORKSPACE_TOOLS,
  nextProblem,
  type HarnessState,
  type IvEvent,
  type PhaseId,
  type ToolName,
  type Wake,
} from "../lib/ai-interview/harness";
import type { Line } from "../lib/screening/fields";
import { boostedKeywords } from "../lib/ai-interview/keywords";
import { newMetrics, observe, summarizeMetrics, type Metrics, type Seen } from "../lib/ai-interview/metrics";
import { runSuite } from "../lib/ai-interview/sandbox";
import { startersFor } from "../lib/ai-interview/starters";
import { pendingQuestion } from "../lib/ai-interview/resume";
import {
  diffLines,
  LANGUAGES,
  publicProblem,
  sceneChange,
  sceneOf,
  sceneText,
  type BoardElement,
  type Language,
  type Problem,
  type RunResult,
  type Scene,
} from "../lib/ai-interview/workspace";

/** What the agent learns from a run: which kinds of cases fail (names), never hidden inputs or expected outputs. */
const runSummary = (r: RunResult) => ({
  passed: r.passed,
  total: r.total,
  status: r.status,
  failing: r.cases.filter((c) => !c.passed).map((c) => c.name),
  runtime_s: r.time,
  memory_kb: r.memory,
  error: r.error ? untrusted("error", r.error.slice(0, 800)) : "",
});

const PHONIC = "https://api.phonic.ai/v1/sts/ws";
const VOICE = "sabrina"; // female, "cheerful" per Phonic
const PHONIC_MODEL = "phonic-1"; // tests/evals/quality, Dec 2026: phonic-1.1 talked longer, praised more and chose the wrong tool more often
const PHONIC_INTELLIGENCE = "standard"; // "high" reasons better but adds delay to every turn
const GOODBYE_MS = 20_000; // the longest end_interview waits for the goodbye to finish playing
const GRACE_MS = 5 * 60_000; // a dropped candidate can rejoin within this, with the clock paused
const KEEP_VOICE_MS = 30_000; // a brief drop (tab flip, network blip) keeps the conversation: no re-greeting on rejoin
const IDLE_MS = 150_000; // coding/design: no speech and no edits for this long wakes the agent (thinking takes a while)
const FLUSH_MS = 15_000; // event log → R2
const BOOKKEEP_EVERY = 6; // transcript lines between background bookkeeping passes; real answers trigger one sooner (answerDue)
const PERSIST_MS = 3_000; // state checkpoints are batched to at most one per this
const HEARTBEAT_MS = 10_000; // saved at least this often while connected: a restart charges nothing past the last save
const SILENT_MS = 20_000; // a page that pings but has sent nothing for this long is gone (network lost, laptop asleep)
// Voice resilience: a dropped Phonic socket is first resumed (same conversation, Phonic holds it ~30 s), then
// replaced; text chat is the last resort, and the room keeps trying to bring voice back from there
const BACKOFF_MS = [500, 1000, 2000, 4000, 5000];
const MAX_PHONIC_FAILURES = BACKOFF_MS.length; // consecutive, without the interviewer ever getting ready
const HANDSHAKE_MS = 30_000; // a WebSocket upgrade slower than this counts as a failure
const READY_MS = 20_000; // config sent, but no ready_to_start_conversation within this
const RESUME_MS = 8_000; // reconnect_conv_id sent, but no conversation_reconnected within this
const FAILING_MS = 60_000; // ...or failing for longer than this
const RECOVER_MS = 45_000; // from text chat, try voice again this often
const OVERTIME_MS = 30_000; // a forced phase change waits up to this for the candidate to finish speaking or drawing
const BOARD_SETTLE_MS = 30_000; // whiteboard: ask about the sketch only after they stop drawing for this long (they see it when they speak anyway)
const WARM_MS = 45_000; // a pre-opened Phonic socket is used within this, else dropped
// Voice standby (cost): Phonic bills per open minute, and coding/design are mostly silent work. After this long with
// nobody speaking, the conversation closes and the room listens for speech itself; it reconnects (pre-warmed) the
// moment the candidate talks, replaying the buffered audio so their first words aren't lost.
const STANDBY_MS = 90_000;
const PREROLL_FRAMES = 38; // ~1.5 s of 40 ms mic frames kept while in standby
const SPEECH_RMS = 900; // PCM16 RMS that counts as speech (the mic has noise suppression on)
const SPEECH_FRAMES = 3; // consecutive loud 40 ms frames (120 ms) before waking

type Saved = {
  sessionId: string;
  state: HarnessState;
  transcript: Line[];
  summary: string;
  summarized: number;
  code: { language: Language; code: string } | null;
  board: { elements: BoardElement[]; raw: unknown[] } | null;
  whiteboard: { topic: string; requirements: string[]; open: boolean } | null; // the design question on screen
  fallback: boolean;
  // Resume bookkeeping, all optional: interviews saved before these existed still load
  at?: number; // when this was saved
  leftAt?: number; // when the candidate last dropped
  owner?: string; // the page that holds the interview (a stale one can't take it back)
  lastCodeAt?: number | null;
  run?: { problem: string; result: RunResult }; // the last test run, to show again after a reload
  finishing?: string; // why the interview is ending, so a restart finishes it instead of carrying on
  metrics?: Metrics;
};

/**
 * One AI interview session. The candidate's browser holds one WebSocket here (mic PCM in, interviewer PCM and
 * room events out); this object holds the Phonic speech-to-speech socket and runs the harness (lib/ai-interview/harness.ts):
 * phase clock, phase-scoped tools, wake triggers, memory, checkpoints and the event log. Tool calls never pass
 * through the browser, so the candidate can't forge them.
 *
 * ponytail: not hibernatable (the outbound Phonic socket keeps the object awake for the call). Fine at Phonic's 10
 * concurrent conversations; that's also the free Durable Object duration budget's natural ceiling.
 */
export class InterviewRoom extends DurableObject<Env> {
  room: RoomContext | null = null;
  s: Saved | null = null;
  client: WebSocket | null = null;
  phonic: WebSocket | null = null;
  phonicFailures = 0;
  ready = false; // Phonic accepted the config
  timer: ReturnType<typeof setInterval> | null = null;
  events: IvEvent[] = [];
  flushedAt = 0;
  flushSeq = 0;
  agentText = "";
  agentSpeaking = false;
  candidateSpeaking = false;
  lastActivity = 0; // speech or edits, for the idle wake
  lastCodeRead = "";
  scene: Scene = { elements: [], connections: [] };
  paused: string | null = null; // proctoring pause reason
  ending = false;
  snapshots = new Map<string, (png: string | null) => void>();
  silence = new Uint8Array(1280); // 40 ms of 16 kHz PCM16, sent while proctoring has the room paused

  // ── Connection ────────────────────────────────────────────────────────────────────────────────────────────────────

  async fetch(request: Request) {
    const sessionId = request.headers.get("X-Session-Id")!;
    // Loaded before the socket is accepted, so what the page sends first is never dropped
    const [context] = await Promise.all([this.room ?? roomContext(sessionId), this.load()]);
    this.room ??= context;
    const room = this.room;
    if (!room || !["onboarded", "live"].includes(room.status) || this.ending)
      return new Response("This interview can't be joined", { status: 409 });
    const { 0: browser, 1: server } = new WebSocketPair();
    server.accept();
    // One tab at a time: a newly opened one takes over and the old one is told why. An old page reconnecting after
    // that (it was offline, so never heard) doesn't take it back
    const url = new URL(request.url);
    const page = url.searchParams.get("page") ?? "";
    const replaced = { t: "error", message: "The interview was opened in another tab." };
    if (url.searchParams.has("again") && this.s?.owner && this.s.owner !== page) {
      server.send(JSON.stringify(replaced));
      server.close(4000, "replaced");
      return new Response(null, { status: 101, webSocket: browser });
    }
    if (this.client) {
      this.send(replaced);
      this.client.close(4000, "replaced");
      // The page noticed the drop before we did: the clock stops where it was last heard
      if (this.s && this.pings) this.s.state = pause(this.s.state, Math.max(this.heardAt, this.s.state.since ?? 0));
    }
    this.client = server;
    if (page !== this.owner) this.lastN = 0;
    this.owner = page;
    this.heardAt = Date.now();
    this.pings = false;
    // The new page reports what's wrong with it now; whatever the last one had is gone with it
    this.hard.clear();
    this.paused = null;
    // Don't start them halfway through a sentence: it's said again once it's finished
    this.skipAudio = this.agentSpeaking;
    this.playUntil = 0; // nothing is queued in the new page
    // Only from the current socket: a replaced one can still deliver what it had buffered
    server.addEventListener(
      "message",
      (e) => this.client === server && void this.onClient(e.data).catch((err) => this.fail("client", err)),
    );
    server.addEventListener("close", () => this.client === server && void this.onDisconnect());
    server.addEventListener("error", () => this.client === server && void this.onDisconnect());
    void this.onConnect().catch((err) => this.fail("connect", err));
    return new Response(null, { status: 101, webSocket: browser });
  }

  /** The saved interview, once per object. After a restart the clock is stopped where the last save left it. */
  async load() {
    if (this.s) return;
    const saved = await this.ctx.storage.get<Saved>("saved");
    if (!saved || this.s) return;
    saved.state = pause(saved.state, Math.max(saved.state.since ?? 0, saved.at ?? Date.now()));
    this.lastCodeAt = saved.lastCodeAt ?? null;
    if (saved.board) this.scene = sceneOf(saved.board.elements);
    this.s = saved;
  }
  owner = "";

  async onConnect() {
    const room = this.room!;
    const now = Date.now();
    await this.ctx.storage.deleteAlarm();
    this.s ??= {
      sessionId: room.id,
      // Only the D1 checkpoint is left: stop its clock where it last started, charging nothing for the gap
      state: room.state ? pause(room.state, room.state.since ?? now) : initState(room.config, now),
      transcript: [],
      summary: "",
      summarized: 0,
      code: null,
      board: null,
      whiteboard: null,
      fallback: false,
    };
    const s = this.s;
    s.owner = this.owner;
    // An open "are you sure?" waited with them: they still get to answer it
    const c = s.state.confirm;
    const left = s.leftAt ?? s.at ?? now;
    if (c && left - c.at < CONFIRM_MS) s.state = { ...s.state, confirm: { ...c, at: now } };
    s.leftAt = undefined;
    // They're back while it was ending (dropped on the goodbye, or a restart): finish, don't reopen
    if (s.finishing && !this.finishing) return this.finish(s.finishing);
    if (this.finishing) return;
    this.phonicFailures = 0;
    this.failingSince = 0;
    const fresh = this.s.state.log.length === 0;
    // The connect path doesn't use the D1 result. persist() waits on it so a checkpoint still sees status 'live'.
    this.marked = markLive(room.id, now);
    this.ctx.waitUntil(this.marked.catch((e) => console.error("markLive", e)));
    this.log({ at: now, type: "session", what: fresh ? "connected" : "resumed" });
    if (fresh) this.log({ at: now, type: "phase", from: null, to: phaseOf(this.s.state), reason: "start" });
    // PostHog (ids only): funnel, drop-offs, reconnects, voice fallbacks, why interviews end
    capture(room.id, fresh ? "interview started" : "interview rejoined", {
      kind: "ai",
      $process_person_profile: false,
    });
    this.lastActivity = now;
    clearTimeout(this.dropTimer);
    await this.prepare(phaseOf(this.s.state));
    this.restoreWorkspace();
    this.timer ??= setInterval(() => void this.onTick().catch((e) => this.fail("tick", e)), 1000);
    if (this.s.fallback) return (this.send({ t: "fallback" }), this.syncClock());
    this.send({ t: "voice" }); // the page may still be showing the text chat
    // A brief drop: the conversation is still open, so carry on in it (no new greeting, nothing to re-brief)
    if (this.phonic && this.ready) {
      this.syncClock();
      this.send({ t: "stage", stage: "ready" });
      this.send({ t: "state", agent: "listening" });
      this.wake(
        "reconnect",
        "Harness: the candidate's connection dropped for a moment and they're back. Welcome them back in one short sentence and continue where you left off; don't ask anything they've already answered.",
        true,
      );
      return;
    }
    // Anything left over from before the drop (a standby, a half-open socket) starts clean
    this.standby = this.resuming = false;
    this.preroll = [];
    this.resumeConv = null;
    this.closePhonic();
    // The clock waits for the interviewer: it starts (or resumes) when Phonic is ready, not when the browser connects
    this.syncClock();
    this.send({ t: "stage", stage: "joining" });
    // Dropped before the interviewer ever spoke: greet them as new
    await this.connectPhonic(s.transcript.some((l) => l.role === "agent") ? "reconnect" : "start");
  }
  dropTimer: ReturnType<typeof setTimeout> | undefined;
  /** In-flight markLive. Checkpoints wait for it; the socket doesn't. */
  marked: Promise<unknown> = Promise.resolve();

  /** `at`: when they were last heard from, when that's earlier than now (a silent drop): the clock stops there. */
  async onDisconnect(at = Date.now()) {
    this.client = null;
    if (this.ending || !this.s) return;
    const now = Date.now();
    this.measure("disconnect");
    this.s.leftAt = at;
    this.s.state = pause(this.s.state, Math.max(at, this.s.state.since ?? at));
    this.syncClock();
    this.log({ at: now, type: "session", what: "disconnected" });
    capture(this.room!.id, "interview dropped", {
      kind: "ai",
      phase: phaseOf(this.s.state),
      $process_person_profile: false,
    });
    this.stopTimer();
    // Keep the voice conversation open briefly: most drops are a tab flip or a network blip and rejoin in seconds
    this.dropTimer = setTimeout(() => !this.client && this.closePhonic(), KEEP_VOICE_MS);
    this.checkpointDirty = true; // the disconnect itself is worth a D1 checkpoint, even if only code or the board changed
    await this.persist();
    await this.flush();
    // Hold the session for the grace period; the alarm ends it if they don't come back
    await this.ctx.storage.setAlarm(now + GRACE_MS);
  }

  async alarm() {
    if (this.retryFinish) return this.finish(this.retryFinish);
    if (this.client) return; // they came back
    await this.load();
    if (!this.s) return;
    this.room ??= await roomContext(this.s.sessionId);
    if (!this.room || this.client) return;
    if (this.s.finishing) return this.finish(this.s.finishing);
    capture(this.room.id, "interview abandoned", { kind: "ai", $process_person_profile: false });
    this.log({
      at: Date.now(),
      type: "session",
      what: "ended",
      detail: "abandoned: didn't rejoin within the grace period",
    });
    await this.finish("abandoned");
  }

  // ── Phonic ────────────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Opens the voice conversation. After an abnormal drop it first resumes the same Phonic conversation
   * (reconnect_conv_id: no new greeting, its context intact); otherwise, or if that fails, it starts a new one primed
   * with the rolling summary. Every attempt has a deadline, so a hung handshake can't stall the interview.
   */
  async connectPhonic(why: "start" | "reconnect" | "retry" | "resume" | "recover") {
    const s = this.s!;
    const phase = phaseOf(s.state);
    if (!phase || this.connecting) return;
    this.connecting = true;
    try {
      this.ready = false;
      this.connectStarted = Date.now();
      const resumeId = this.resumeConv;
      this.resumeConv = null;
      if (resumeId) {
        const ws = await this.openPhonic(resumeId);
        if (ws && this.client && !this.ending) {
          this.attach(ws, true);
          this.log({ at: Date.now(), type: "session", what: "resumed", detail: "voice: same conversation" });
          this.deadline(ws, RESUME_MS, "resume timed out");
          return;
        }
        ws?.close(1000, "unused");
      }
      // A socket pre-opened while the candidate read the overview (warm()) skips the slow handshake.
      // If that handshake is still in flight, share it instead of opening a second one.
      const warm = this.warmed;
      this.warmed = null;
      let ws = warm && Date.now() - warm.at < WARM_MS ? warm.ws : null;
      if (!ws) {
        if (warm) warm.ws.close(1000, "stale");
        ws = await this.freshSocket();
        if (ws) this.claimWarm(ws); // warm()'s expiry timer must not close a socket we're about to attach
      }
      if (!ws) return void this.onPhonicFailure("upgrade failed");
      if (!this.client || this.ending) return void ws.close(1000, "unused");
      this.attach(ws);
      // Greeted as new only if the interviewer has never spoken (a retry after a restart isn't a new interview)
      const met = this.everReady || why === "reconnect" || s.transcript.some((l) => l.role === "agent");
      this.sendConfig(ws, phase, met ? why : "start");
      this.deadline(ws, READY_MS, "not ready in time");
    } finally {
      this.connecting = false;
    }
  }
  connecting = false;
  everReady = false; // the interviewer has been live at least once in this object's life
  resumeConv: string | null = null; // the Phonic conversation to resume after an abnormal close
  convId: string | null = null;

  attach(ws: WebSocket, resumed = false) {
    if (!resumed) this.convId = null; // a tool call from the old conversation can't be answered in this one
    this.claimWarm(ws); // a warmed socket is attached once
    this.phonic = ws;
    // Whatever was mid-sentence on the last socket never finishes: left set, it would hold back every prompt
    this.agentSpeaking = this.candidateSpeaking = this.skipAudio = false;
    ws.addEventListener("message", (e) => void this.onPhonic(ws, e.data).catch((err) => this.fail("phonic", err)));
    ws.addEventListener("close", (e) => this.phonic === ws && this.onPhonicClosed(e.code, e.reason));
    ws.addEventListener("error", () => this.phonic === ws && this.onPhonicClosed(1006, "error"));
  }

  /** The conversation must be ready within `ms`, or the attempt counts as a failure and the next one starts. */
  deadline(ws: WebSocket, ms: number, why: string) {
    setTimeout(() => {
      if (this.phonic !== ws || this.ready) return;
      this.phonic = null;
      try {
        ws.close(1000, why);
      } catch {}
      this.log({ at: Date.now(), type: "session", what: "error", detail: `phonic ${why}` });
      void this.onPhonicFailure(why);
    }, ms);
  }

  sendConfig(ws: WebSocket, phase: PhaseId, why: string) {
    const room = this.room!;
    ws.send(
      JSON.stringify({
        type: "config",
        model: PHONIC_MODEL,
        intelligence_level: PHONIC_INTELLIGENCE,
        system_prompt: this.prompt(phase),
        voice_id: VOICE,
        input_format: "pcm_16000",
        output_format: "pcm_16000",
        generate_welcome_message: why === "start",
        welcome_message: null,
        tools: this.phaseTools(phase),
        // Thinking pauses are handled by choose_not_to_respond (the model hears "hmm, so..." and stays quiet), so the
        // endpoint itself can be short: every turn pays this silence. ponytail: tune from the logged first-audio latency
        turn_taking: "relaxed",
        vad_min_silence_duration_ms: 800,
        // Typing and fan noise with an open mic shouldn't start a turn; keep the first syllable
        vad_threshold: 0.55,
        vad_min_speech_duration_ms: 200,
        vad_prebuffer_duration_ms: 300,
        // "yeah", "okay" or "so..." shouldn't cut the interviewer off
        min_words_to_interrupt: 3,
        no_input_poke_sec: null, // the harness decides when to nudge (idle wake), not a silence timer
        no_input_end_conversation_sec: 600,
        websocket_timeout_sec: 300,
        boosted_keywords: this.keywords(),
        external_id: room.id,
      }),
    );
    const note =
      why === "reconnect" || why === "retry"
        ? "Harness: the connection was restored. Welcome them back in one sentence and continue where you left off."
        : why === "recover"
          ? "Harness: voice is working again after a text-chat stretch. Tell them in one sentence that you can continue by voice, then continue where you left off."
          : "";
    // A wake queued during the reconnect (phase change, time warning) still gets said, after the welcome back
    if (note)
      this.pendingWake = {
        why: this.pendingWake?.why ?? "reconnect",
        text: [note, this.pendingWake?.text].filter(Boolean).join("\n"),
        // Nothing else queued: the unanswered question is simply said again
        again: why !== "recover" && (!this.pendingWake || !!this.pendingWake.again),
      };
  }
  /** Speech recognition hints: the problem's words and the candidate's own projects and technologies first. */
  keywords() {
    const room = this.room!;
    const p = this.problem(this.s?.state.assigned.problem);
    return boostedKeywords({
      problem: p ? [p.title, ...(p.env ? [LANGUAGES[p.env].label] : [])] : [],
      identifiers: p?.signature?.args ?? [],
      company: room.job.company,
      ...room.speech,
      tech: room.plan.claims
        .toSorted((a, b) => Number(b.depth === "deep") - Number(a.depth === "deep"))
        .flatMap((c) => c.tech),
      skills: room.candidate.skills,
    });
  }
  pendingWake: { why: Wake; text: string; again?: boolean } | null = null;
  turnEnded = 0; // when the candidate last finished speaking, until the reply's first audio (latency log)
  connectStarted = 0;
  warmed: { ws: WebSocket; at: number } | null = null;
  /** One in-flight Phonic handshake shared by warm() and connectPhonic. Resume uses its own URL. */
  opening: Promise<WebSocket | null> | null = null;

  /** Drops a warmed socket once connectPhonic owns it, so it is never attached twice. */
  claimWarm(ws: WebSocket) {
    if (this.warmed?.ws === ws) this.warmed = null;
  }

  freshSocket() {
    if (!this.opening) {
      const pending = this.openPhonic();
      this.opening = pending;
      void pending.finally(() => {
        if (this.opening === pending) this.opening = null;
      });
    }
    return this.opening;
  }

  /**
   * The WebSocket handshake with Phonic (no config yet: nothing is billed or said until config is sent), or a resume
   * of an existing conversation. Null on failure or after HANDSHAKE_MS.
   */
  async openPhonic(resumeId?: string) {
    const t0 = Date.now();
    const url = resumeId ? `${PHONIC}?reconnect_conv_id=${encodeURIComponent(resumeId)}` : PHONIC;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const res = await Promise.race([
      fetch(url, { headers: { Upgrade: "websocket", Authorization: `Bearer ${this.env.PHONIC_API_KEY}` } }),
      new Promise<null>((r) => (timer = setTimeout(() => r(null), HANDSHAKE_MS))),
    ])
      .catch((e) => (console.error("phonic connect", String(e)), null))
      .finally(() => clearTimeout(timer));
    const ws = res?.webSocket;
    if (!ws) {
      console.error("phonic upgrade failed", res?.status ?? "timeout", await res?.text().catch(() => ""));
      return null;
    }
    ws.accept();
    console.log(JSON.stringify({ msg: "phonic connected", ms: Date.now() - t0 }));
    return ws;
  }

  /**
   * Called while the candidate reads the overview: opens the Phonic socket ahead of time so the interviewer joins
   * right after Start (the handshake is the slow part). Idempotent; an unused socket expires after WARM_MS.
   */
  async warm() {
    if (this.ending || this.phonic || (this.warmed && Date.now() - this.warmed.at < WARM_MS)) return;
    const ws = await this.freshSocket();
    // connectPhonic may have attached or closed this socket while we waited. Don't store it a second time.
    if (!ws || ws.readyState !== WebSocket.OPEN || this.ending || this.phonic || this.warmed?.ws === ws) return;
    const entry = { ws, at: Date.now() };
    this.warmed = entry;
    ws.addEventListener("close", () => void (this.warmed === entry && (this.warmed = null)));
    setTimeout(() => {
      if (this.warmed !== entry) return;
      this.warmed = null;
      ws.close(1000, "unused");
    }, WARM_MS);
  }

  phaseTools(phase: PhaseId) {
    const enums = enumsFor(this.room!.config, this.room!.plan);
    return [
      ...toolsFor(phase, { design: this.room!.config.design.enabled }).map((n) => phonicTool(n, enums)),
      // Lets the model stay quiet when the candidate is thinking out loud (null: silent until they speak again)
      { type: "built_in", name: "choose_not_to_respond", tool_config: { respond_after_sec: null } },
    ];
  }

  prompt(phase: PhaseId) {
    return systemPrompt(phase, this.promptCtx(), this.s!.state, Date.now());
  }

  /** What the prompts need: the plan, the job, and memory (rolling summary + the last few lines, for a fresh conversation). */
  promptCtx() {
    const r = this.room!;
    const s = this.s!;
    const recent = s.transcript
      .slice(-8)
      .map((l) => `${l.role === "agent" ? "You" : "Candidate"}: ${l.text}`)
      .join("\n");
    return {
      job: r.job,
      candidate: r.candidate,
      plan: r.plan,
      config: r.config,
      summary: [s.summary, recent && `Most recent lines:\n${recent}`].filter(Boolean).join("\n\n"),
      problem: this.problem(s.state.assigned.problem) ?? r.plan.problems?.[0],
      faq: r.faq,
    };
  }

  /** A problem from this candidate's plan (primary or a backup). */
  problem(id: string | undefined): Problem | undefined {
    return id ? this.room!.plan.problems?.find((p) => p.id === id) : undefined;
  }

  /** Starter files don't change for a problem. showProblem and the code path both read them. */
  starterCache = new Map<string, Partial<Record<Language, string>>>();
  starters(p: Problem) {
    let files = this.starterCache.get(p.id);
    if (!files) this.starterCache.set(p.id, (files = startersFor(p)));
    return files;
  }

  /** Puts a problem in the candidate's editor with fresh starter code. */
  showProblem(p: Problem) {
    const s = this.s!;
    s.state = {
      ...s.state,
      assigned: { ...s.state.assigned, problem: p.id, tried: [...(s.state.assigned.tried ?? []), p.id] },
    };
    // Their language carries over between code problems; an environment problem fixes its own
    const files = this.starters(p);
    const language = (s.code && s.code.language in files ? s.code.language : Object.keys(files)[0]) as Language;
    s.code = { language, code: files[language] ?? "" };
    this.lastCodeRead = s.code.code; // the agent knows the starter: only the candidate's changes are news
    this.log({ at: Date.now(), type: "assign", what: "problem", id: p.id });
    this.send({ t: "problem", problem: publicProblem(p), starter: files, code: s.code });
  }

  /** The harness puts the round's work on screen itself (deterministic, nothing for the agent to narrate). */
  async prepare(phase: PhaseId | null) {
    const first = this.room!.plan.problems?.[0];
    if (phase === "coding" && first && !this.s!.state.assigned.problem) this.showProblem(first);
    // Leaving the technical round closes a whiteboard the agent left open
    if (phase !== "technical" && this.s!.whiteboard?.open) this.closeWhiteboard();
  }

  closeWhiteboard() {
    const s = this.s!;
    if (s.whiteboard) s.whiteboard = { ...s.whiteboard, open: false };
    this.send({ t: "board-close" });
  }

  /** Re-briefs the agent for a new phase: that phase's tools, then its private brief. */
  brief(phase: PhaseId) {
    this.sendPhonic({ type: "update_tools_subset", tools: this.phaseTools(phase) });
    this.sendPhonic({
      type: "add_system_message",
      system_message: phaseBrief(phase, this.promptCtx(), this.s!.state, Date.now()),
    });
  }

  sendPhonic(msg: object) {
    try {
      this.phonic?.send(JSON.stringify(msg));
    } catch {
      // closing; the close handler reconnects
    }
  }

  closePhonic() {
    const ws = this.phonic;
    this.phonic = null;
    this.ready = false;
    try {
      ws?.close(1000, "done");
    } catch {}
  }

  onPhonicClosed(code: number, reason: string) {
    this.phonic = null;
    this.ready = false;
    this.syncClock(); // voice is down: the candidate isn't losing time while it reconnects
    if (this.ending || !this.client || this.s?.fallback) return;
    // Phonic ends a conversation on its own after long silences or errors: the interview isn't over. A network-level
    // drop can resume the same conversation; anything else starts a new one
    this.log({
      at: Date.now(),
      type: "session",
      what: "error",
      detail: `phonic closed ${code} ${reason}`.slice(0, 200),
    });
    if (this.convId && (code === 1006 || code === 1012 || (code === 1001 && /restart/i.test(reason))))
      this.resumeConv = this.convId;
    void this.onPhonicFailure(`closed ${code}`);
  }

  async onPhonicFailure(detail: string) {
    if (this.ending || !this.client) return;
    // Trying to bring voice back from text chat: stay in chat quietly and try again later
    if (this.s!.fallback) return;
    this.measure("voice_drop");
    this.phonicFailures++;
    this.failingSince ||= Date.now();
    if (this.phonicFailures > MAX_PHONIC_FAILURES || Date.now() - this.failingSince > FAILING_MS) {
      // Voice has failed for a while: carry on as a text chat in the room, and keep trying to bring voice back
      this.s!.fallback = true;
      this.resuming = false;
      this.preroll = [];
      this.lastRecover = Date.now();
      this.log({ at: Date.now(), type: "session", what: "fallback", detail });
      capture(this.room!.id, "interview voice fallback", { kind: "ai", detail, $process_person_profile: false });
      this.send({ t: "fallback" });
      this.syncClock();
      await this.textReply(
        "The voice connection failed, so the interview continues by text for now. Tell the candidate in one sentence and continue.",
      );
      return;
    }
    this.send({ t: "stage", stage: "reconnecting", attempt: this.phonicFailures });
    await new Promise((r) => setTimeout(r, BACKOFF_MS[this.phonicFailures - 1]));
    if (this.client && !this.ending && !this.phonic) await this.connectPhonic("retry");
  }
  lastRecover = 0;
  failingSince = 0; // first failure since the interviewer was last ready

  async onPhonic(ws: WebSocket, data: string | ArrayBuffer) {
    if (this.phonic !== ws || typeof data !== "string") return;
    const m = JSON.parse(data) as { type: string; [k: string]: unknown };
    const now = Date.now();
    this.measure(m.type, m as Seen, now);
    switch (m.type) {
      case "ready_to_start_conversation":
      case "conversation_reconnected":
        return this.onReady(m.type);
      case "conversation_created":
        this.convId = String(m.conversation_id);
        return this.log({ at: now, type: "session", what: "connected", detail: `phonic ${this.convId}` });
      case "audio_chunk": {
        if (this.turnEnded) {
          // First audio of a reply: the latency the candidate feels (end of their speech → interviewer's voice)
          console.log(JSON.stringify({ msg: "first audio", ms: now - this.turnEnded, timings: m.timings ?? null }));
          this.turnEnded = 0;
        }
        if (m.audio && this.client && !this.paused && !this.skipAudio) {
          // Native base64 (nodejs_compat): ~50 frames/s each way, so the hot path stays well inside the CPU budget
          const pcm = Buffer.from(m.audio as string, "base64");
          this.client.send(pcm);
          // The browser queues audio: 32 bytes of 16 kHz PCM16 is 1 ms of playback still to come
          if (this.agentSpeaking || m.text) this.playUntil = Math.max(now, this.playUntil) + pcm.length / 32;
        }
        if (m.text) {
          this.agentText += m.text as string;
          this.send({ t: "cap", who: "agent", text: this.agentText });
        }
        return;
      }
      case "assistant_started_speaking":
        this.lastSpeech = now;
        this.agentSpeaking = true;
        this.skipAudio = false;
        if (this.queuedReply?.again) this.queuedReply = null; // already carrying on: don't repeat the question after it
        this.agentText = "";
        return this.send({ t: "state", agent: "speaking" });
      case "assistant_finished_speaking":
        this.agentSpeaking = false;
        this.skipAudio = false;
        this.send({ t: "state", agent: "listening" });
        // In the transcript before anything queued is sent: a "welcome back" repeats the line just finished
        const said = this.utter("agent", this.agentText, now);
        this.flushReply();
        return said;
      case "interrupted_response":
        // Barge-in: drop the audio the browser still has queued, keep only what was actually said
        this.agentSpeaking = false;
        this.skipAudio = false;
        // Not over the goodbye: a "thanks, bye" back shouldn't cut its queued audio off
        if (!this.leaving) {
          this.send({ t: "flush" });
          this.playUntil = 0;
        }
        this.send({ t: "state", agent: "listening" });
        return this.utter("agent", String(m.text ?? this.agentText), now, true);
      case "user_started_speaking":
        this.candidateSpeaking = true;
        this.queuedReply = null; // their turn gets its own reply; the harness note is already in context
        this.lastActivity = now;
        this.pushWorkspace(); // so the reply to what they're saying sees their latest code or sketch
        return this.send({ t: "you", speaking: true });
      case "user_finished_speaking":
        this.lastSpeech = now;
        this.nudges = 0;
        this.candidateSpeaking = false;
        this.lastActivity = now;
        this.turnEnded = now;
        this.send({ t: "you", speaking: false });
        return this.send({ t: "state", agent: "thinking" });
      case "input_cancelled":
        // Noise, not speech: no user_finished_speaking follows, and a stuck flag would block every queued reply
        this.candidateSpeaking = false;
        this.send({ t: "you", speaking: false });
        this.send({ t: "state", agent: "listening" });
        return this.flushReply();
      case "input_text":
        this.send({ t: "cap", who: "you", text: String(m.text ?? "") });
        if (this.s && String(m.text ?? "").trim()) {
          this.s.state = heard(this.s.state);
          await this.onCandidateLine(String(m.text), now);
        }
        return this.utter("candidate", String(m.text ?? ""), now);
      case "tool_call":
        return this.onToolCall(String(m.tool_call_id), String(m.tool_name), m.parameters);
      case "assistant_chose_not_to_respond":
        this.turnEnded = 0;
        return this.send({ t: "state", agent: "listening" });
      case "assistant_ended_conversation":
        // Only end_interview (or the clock) ends the interview; Phonic ending its conversation just means reconnect
        if (!this.ending) this.onPhonicClosed(1000, "assistant ended conversation");
        return;
      case "error":
        console.error("phonic error", JSON.stringify(m).slice(0, 500));
        return this.log({ at: now, type: "session", what: "error", detail: JSON.stringify(m.error).slice(0, 300) });
      default:
        return;
    }
  }

  /** The interviewer is live: a new conversation accepted its config, or a dropped one resumed. */
  onReady(how: string) {
    const s = this.s!;
    const now = Date.now();
    console.log(JSON.stringify({ msg: "interviewer ready", how, ms: now - this.connectStarted }));
    this.ready = true;
    this.resuming = false;
    this.everReady = true;
    this.phonicFailures = 0;
    this.failingSince = 0;
    if (s.fallback) {
      // Voice is back after a text-chat stretch
      s.fallback = false;
      this.log({ at: now, type: "session", what: "resumed", detail: "voice restored" });
      this.send({ t: "voice" });
    }
    this.syncClock();
    if (how !== "conversation_reconnected") {
      // A new conversation has never seen the workspace: the next push sends it whole, not a diff against nothing
      this.lastCodeRead = "";
      this.lastBoardPush = "";
      this.pushWorkspace();
    }
    this.send({ t: "stage", stage: "ready" });
    this.send({ t: "state", agent: "listening" });
    for (const f of this.preroll.splice(0)) this.sendAudio(f); // what they said while the conversation resumed
    this.lastSpeech = now;
    // Tools that finished while voice was down: before any reply is asked for, so it takes them into account
    for (const { conversation, id, output, note } of this.toolNotes.splice(0))
      this.sendPhonic(
        this.convId === conversation
          ? { type: "tool_call_output", tool_call_id: id, output }
          : { type: "add_system_message", system_message: note },
      );
    // A resumed conversation already knows everything; a new one gets the reconnect note (raised before, counted then)
    if (this.pendingWake && how !== "conversation_reconnected") {
      this.queuedReply = this.pendingWake;
      this.flushReply();
    }
    this.pendingWake = null;
  }

  /**
   * Keeps the agent in sync with the candidate's workspace without tool calls: when they start speaking, the code or
   * whiteboard changes since the agent last saw them are added to its context, so its reply can refer to them.
   */
  pushWorkspace() {
    const s = this.s!;
    if (phaseOf(s.state) === "coding" && s.code && s.code.code !== this.lastCodeRead) {
      const diff = diffLines(this.lastCodeRead, s.code.code);
      this.lastCodeRead = s.code.code;
      const body =
        diff.length < 2500 ? `changes since you last saw it:\n${diff}` : `full code:\n${s.code.code.slice(0, 6000)}`;
      this.sendPhonic({
        type: "add_system_message",
        system_message: `Harness: the candidate's ${LANGUAGES[s.code.language].label} code now, ${untrusted("code", body)}`,
      });
    }
    if (s.whiteboard?.open) this.pushBoard();
  }

  pushBoard() {
    // Unchanged sketch: skip stringify on every utterance. A new conversation (nothing pushed yet) still sends the board.
    if (!this.boardPending && this.lastBoardPush) return;
    const scene = JSON.stringify(this.scene);
    if (scene === this.lastBoardPush) return;
    this.lastBoardPush = scene;
    this.boardPending = false;
    this.sendPhonic({
      type: "add_system_message",
      system_message: `Harness: the whiteboard now: ${this.scene.elements.length ? untrusted("whiteboard", sceneText(this.scene).slice(0, 3000)) : "empty"}`,
    });
  }
  lastBoardPush = "";
  boardPending = false; // the sketch changed and the agent hasn't seen it
  boardChangedAt = 0;

  /** One finished utterance: transcript, event log, a batched checkpoint, and background bookkeeping. */
  async utter(role: Line["role"], text: string, at: number, interrupted = false) {
    const t = text.trim();
    if (!t) return;
    const s = this.s!;
    s.transcript.push({ role, text: t });
    this.measure("utterance", { role, text: t }, at);
    this.log({ at, type: "utterance", role, text: t, ...(interrupted && { interrupted }) });
    this.persistSoon();
    if (
      s.transcript.length - s.summarized >= BOOKKEEP_EVERY ||
      answerDue(s.state, role, t, Date.now() - this.bookkeptAt)
    )
      void this.bookkeep();
  }
  bookkeptAt = 0; // when the last pass started

  /**
   * Runs the bookkeeper on the lines it hasn't seen: summary for the prompts, evidence for the evaluator. In parallel
   * with the conversation, one pass at a time (lines that arrive meanwhile go in the next pass).
   */
  bookkeep(): Promise<void> {
    if (this.bookkeeping) return this.bookkeeping;
    const s = this.s!;
    const room = this.room!;
    const from = s.summarized;
    const upto = s.transcript.length;
    const phase = phaseOf(s.state) ?? "wrapup";
    if (upto <= from) return Promise.resolve();
    this.bookkeptAt = Date.now();
    this.bookkeeping = bookkeep({
      previous: s.summary,
      lines: s.transcript.slice(from, upto),
      claims: room.plan.claims,
      rubric: room.config.rubric,
      topic: s.state.topic,
      context: s.transcript.slice(Math.max(0, from - 2), from),
      facts: s.state.facts,
      questions: room.plan.questions,
    })
      .then((b) => {
        s.summary = b.summary;
        s.summarized = upto;
        s.state = applyBookkeeping(s.state, b, phase, Date.now());
        // Keep the conversation moving: the follow-up this answer calls for, a new topic, a wrong fact set straight.
        // Context only, applied at the agent's next turn; skipped when the phase moved on during the pass.
        if (!this.ending && !this.finishing) {
          // They've answered something else since this pass started: its follow-up is out of date
          const stale = s.transcript.slice(upto).some((l) => l.role === "candidate");
          const st = steer(s.state, stale ? { ...b, answer: null } : b, {
            phase,
            plan: room.plan,
            board: !!s.whiteboard?.open,
            rubric: room.config.rubric,
          });
          s.state = st.state;
          for (const note of st.notes) {
            this.log({ at: Date.now(), type: "session", what: "steer", detail: note.slice(9, 160) });
            if (s.fallback) this.steerNotes.push(note);
            else this.sendPhonic({ type: "add_system_message", system_message: note });
          }
        }
        this.persistSoon();
      })
      .catch((e) => this.fail("bookkeeping", e))
      .finally(() => (this.bookkeeping = null));
    return this.bookkeeping;
  }
  bookkeeping: Promise<void> | null = null;
  /** Text fallback: steering notes waiting for the next typed reply (there is no context to add them to between turns). */
  steerNotes: string[] = [];

  /** State checkpoints (D1 for the report, DO storage for a restart), batched so tool calls and lines never wait on them. */
  /** `checkpoint: false` only for code/board edits: they live in DO storage, and the D1 checkpoint doesn't store them. */
  persistSoon(checkpoint = true) {
    if (checkpoint) this.checkpointDirty = true;
    this.persistTimer ??= setTimeout(() => void this.persist().catch((e) => this.fail("persist", e)), PERSIST_MS);
  }
  persistTimer: ReturnType<typeof setTimeout> | null = null;

  checkpointDirty = false; // state or transcript changed. Code and board live in DO storage only (checkpoint() doesn't store them).

  async persist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    const s = this.s;
    if (!s || this.ending) return;
    const writeCheckpoint = this.checkpointDirty;
    this.checkpointDirty = false;
    s.at = Date.now();
    s.lastCodeAt = this.lastCodeAt;
    // allowUnconfirmed: a storage write would otherwise hold back every outgoing message (the interviewer's audio)
    // until it is durable; a checkpoint every few seconds isn't worth an audible hiccup
    try {
      await Promise.all([
        writeCheckpoint ? this.marked.then(() => checkpoint(this.room!.id, s.state, s.transcript)) : undefined,
        this.ctx.storage.put("saved", s, { allowUnconfirmed: true }),
        // The report is built from the event log: lines in it go to R2 with the state, not 15 s later
        this.events.some((e) => e.type === "utterance") ? this.flush() : undefined,
      ]);
    } catch (e) {
      if (writeCheckpoint) this.checkpointDirty = true;
      throw e;
    }
  }

  // ── Tools ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  async onToolCall(id: string, name: string, params: unknown) {
    this.toolsInFlight++;
    const conversation = this.convId;
    try {
      const output = await this.runTool(id, name, params);
      this.measure("tool_result", { tool_name: name, output });
      if (this.ready && this.convId === conversation)
        return this.sendPhonic({ type: "tool_call_output", tool_call_id: id, output });
      // The conversation that asked is gone (dropped mid-call): the next one is told what came of it
      const note = `Harness: the ${name} call made just before the connection dropped has finished: ${JSON.stringify(output).slice(0, 3000)}. Don't call it again for the same thing.`;
      if (this.ready) this.sendPhonic({ type: "add_system_message", system_message: note });
      else this.toolNotes.push({ conversation, id, output, note });
    } finally {
      this.toolsInFlight--;
    }
  }
  toolNotes: { conversation: string | null; id: string; output: unknown; note: string }[] = [];
  toolsInFlight = 0;
  lastSpeech = 0;
  nudges = 0; // idle nudges since the candidate last spoke

  /** Validates (phase + schema), runs, logs. Shared by the voice agent and the text fallback. */
  async runTool(id: string, name: string, params: unknown): Promise<unknown> {
    const s = this.s!;
    const room = this.room!;
    const now = Date.now();
    this.log({ at: now, type: "tool_call", id, name, args: params });
    const v = validateCall(s.state, name, params, enumsFor(room.config, room.plan));
    let result: unknown;
    let effect: "advance" | "switch" | "easier" | "end" | undefined;
    if (!v.ok) result = { error: v.error };
    else if (WORKSPACE_TOOLS.includes(v.name)) result = await this.workspaceTool(v.name, v.args);
    else {
      const out = applyTool(s.state, v.name, v.args, { plan: room.plan }, now);
      s.state = out.state;
      result = out.result;
      effect = out.effect;
    }
    // An approved move happens now, so the new phase's tools and brief reach the agent before it continues; the
    // tool result tells it to follow them (no extra generate_reply: it's already mid-turn and would talk twice)
    if (effect === "advance") {
      const to = await this.transition("approved");
      if (to)
        result = {
          approved: true,
          now_in_phase: PHASES[to].label,
          next: "Say one short transition sentence, then follow the Harness brief for this phase.",
        };
    }
    if (effect === "switch" || effect === "easier")
      result = this.switchProblem(String(v.ok && v.args.reason), effect === "easier");
    this.log({ at: Date.now(), type: "tool_result", id, name, result });
    if (effect === "end") s.finishing = "completed";
    // A tool changes what's on screen or where the interview is: saved now, not in a few seconds
    this.checkpointDirty = true;
    void this.persist().catch((e) => this.fail("persist", e));
    if (effect === "end") setTimeout(() => void this.endAfterGoodbye(), 0);
    return result;
  }

  /** Puts the next backup problem on screen (an easier one when asked) and re-briefs the agent with its hints. */
  switchProblem(reason: string, easier = false) {
    const s = this.s!;
    const current = this.problem(s.state.assigned.problem);
    const next = nextProblem(this.room!.plan.problems ?? [], s.state.assigned.tried ?? [], current, easier);
    if (!next) return { error: "No backup problem left. Simplify the current one with a hint instead." };
    this.showProblem(next);
    this.log({
      at: Date.now(),
      type: "session",
      what: "resumed",
      detail: `problem switched${easier ? " (easier)" : ""}: ${reason.slice(0, 120)}`,
    });
    this.sendPhonic({
      type: "add_system_message",
      system_message: phaseBrief("coding", this.promptCtx(), s.state, Date.now()),
    });
    return {
      ok: true,
      title: next.title,
      difficulty: next.difficulty,
      environment: next.env ? LANGUAGES[next.env].label : "code (any language)",
      statement: next.statement,
      note: `The new problem is on their screen with fresh starter code. Introduce it in one or two sentences.${easier && current && next.difficulty === current.difficulty ? " It's the simplest one left (same difficulty label, smaller scope)." : ""}`,
    };
  }

  /**
   * Skips and problem switches are the candidate's call, confirmed first, and never left to the agent noticing (or
   * arguing): a request opens a confirmation and the agent asks; a clear yes is carried out here, a clear no cancels it.
   * Anything less clear stays with the agent (its request_phase_transition / switch_problem is approved after an answer).
   */
  async onCandidateLine(text: string, now: number) {
    const s = this.s!;
    const intent = requestIntent(text, phaseOf(s.state));
    const c = s.state.confirm;
    if (c && now - c.at < CONFIRM_MS && s.state.heard > c.heard) {
      // heard > c.heard: a line after the request (the request itself was counted when the confirmation opened)
      const answer = answerConfirm(c.action, text, intent);
      if (answer === "no") {
        s.state = { ...s.state, confirm: null };
        this.log({ at: now, type: "session", what: "confirm", detail: `${c.action} declined` });
        if (intent !== "question") return;
      } else if (answer) {
        s.state = { ...s.state, confirm: null };
        this.log({ at: now, type: "session", what: "confirm", detail: `${answer} confirmed` });
        if (answer !== "skip") {
          const r = this.switchProblem(
            `the candidate asked for ${answer === "easier" ? "an easier" : "a different"} problem`,
            answer === "easier",
          );
          if ("ok" in r)
            this.wake(
              "phase",
              `Harness: the candidate confirmed, and a new problem, "${r.title}", is on their screen. Acknowledge in a few words and introduce it in one or two sentences.`,
            );
          return;
        }
        const to = await this.transition("approved");
        if (to)
          this.wake(
            "phase",
            `Harness: the candidate confirmed, so the interview has moved on to the ${PHASES[to].label} phase. Acknowledge in a few words, then begin it.`,
          );
        return;
      }
    }
    if (intent === "question")
      return this.sendPhonic({ type: "add_system_message", system_message: NEW_QUESTION_NOTE });
    if (!intent) return;
    // Nothing left to swap to: don't offer it. The brief tells the agent what to say about the last problem
    const { tried = [], problem } = s.state.assigned;
    const problems = this.room!.plan.problems ?? [];
    if (intent !== "skip" && !nextProblem(problems, tried, this.problem(problem), intent === "easier")) return;
    const open = openConfirm(s.state, intent, now);
    if (!open) return;
    s.state = open.state;
    this.log({ at: now, type: "session", what: "confirm", detail: `${intent} requested` });
    this.sendPhonic({ type: "add_system_message", system_message: open.note });
  }

  async workspaceTool(name: ToolName, a: Record<string, string | number>): Promise<unknown> {
    const s = this.s!;
    const now = Date.now();
    switch (name) {
      case "run_tests": {
        // Examples and hidden tests in parallel: one wait, not two
        const [examples, hidden] = await Promise.all([
          this.execute("agent", "visible"),
          this.execute("agent", "hidden"),
        ]);
        if (typeof hidden === "string") return { error: hidden };
        return { examples: typeof examples === "string" ? examples : runSummary(examples), hidden: runSummary(hidden) };
      }
      case "open_whiteboard": {
        const topic = String(a.topic);
        const requirements = String(a.requirements)
          .split(/[;\n]/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 5);
        s.state = { ...s.state, assigned: { ...s.state.assigned, design: topic } };
        // A new question starts on a clean board; reopening the same one keeps the sketch
        if (s.whiteboard?.topic !== topic) {
          s.board = null;
          this.scene = { elements: [], connections: [] };
        }
        s.whiteboard = { topic, requirements, open: true };
        this.log({ at: now, type: "assign", what: "design", id: topic });
        this.send({
          t: "design",
          design: { id: topic, title: topic, prompt: "", requirements },
          elements: s.board?.raw ?? [],
        });
        return { ok: true, note: "The whiteboard is open on their screen with this question." };
      }
      case "close_whiteboard":
        this.closeWhiteboard();
        return { ok: true };
      case "read_whiteboard": {
        if (!this.scene.elements.length && !s.board?.elements.length) return { scene: "The whiteboard is empty." };
        this.lastBoardPush = JSON.stringify(this.scene);
        this.boardPending = false;
        const scene = untrusted("whiteboard", sceneText(this.scene).slice(0, 3000));
        // Freehand strokes don't show up in the structure: describe the image as well
        const freehand = s.board?.elements.some((e) => e.type === "freedraw");
        if (!freehand) return { scene };
        const png = await this.requestSnapshot();
        const description = png ? await describeBoard(png) : "";
        return description ? { scene, drawing: untrusted("whiteboard_image", description) } : { scene };
      }
      default:
        return { error: `Unknown workspace tool ${name}` };
    }
  }

  /** Runs the current code in the sandbox (candidate: visible only; agent: either). Logged, shown, remembered. */
  /** A string result is an error message for the agent. */
  async execute(by: "candidate" | "agent", suite: "visible" | "hidden"): Promise<RunResult | string> {
    const s = this.s!;
    const p = this.problem(s.state.assigned.problem);
    if (!p || !s.code) return "No problem assigned yet.";
    const { language, code } = s.code;
    this.send({ t: "running", suite, by });
    this.running = { suite, by };
    const r = await runSuite(language, code, suite === "visible" ? p.visible : p.hidden, suite).finally(
      () => (this.running = null),
    );
    if (r.status === "unavailable") {
      this.send({ t: "run", result: r });
      return "Execution unavailable right now: continue the discussion verbally.";
    }
    const at = Date.now();
    s.state = {
      ...s.state,
      runs: [...s.state.runs, { at, by, suite, passed: r.passed, total: r.total, status: r.status }].slice(-50),
    };
    this.log({ at, type: "run", by, language, result: r });
    s.run = { problem: p.id, result: r };
    this.persistSoon();
    this.send({ t: "run", result: r });
    return r;
  }

  running: { suite: "visible" | "hidden"; by: "candidate" | "agent" } | null = null;

  requestSnapshot() {
    const id = crypto.randomUUID();
    this.send({ t: "snapshot", id });
    return new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => (this.snapshots.delete(id), resolve(null)), 8000);
      this.snapshots.set(id, (png) => (clearTimeout(timer), this.snapshots.delete(id), resolve(png)));
    });
  }

  // ── Phases, clock, wakes ──────────────────────────────────────────────────────────────────────────────────────────

  async onTick() {
    const s = this.s;
    if (!s || this.ending) return;
    const now = Date.now();
    if (this.client && this.pings && now - this.heardAt > SILENT_MS) {
      const gone = this.client;
      const at = this.heardAt;
      this.client = null;
      gone.close(4001, "silent");
      return this.onDisconnect(at);
    }
    // Saved while nothing changes too, and the alarm moved on: it only fires if this object dies and they don't return
    if (this.client && now - this.beatAt > HEARTBEAT_MS) {
      this.beatAt = now;
      this.persistSoon(false);
      void this.ctx.storage.setAlarm(now + GRACE_MS, { allowUnconfirmed: true });
    }
    this.measure("topic", { label: s.state.topic?.label }, now);
    const due = tick(s.state, now);
    if (due === "warn") this.warnTime(now);
    if (due === "force" || due === "wrap") {
      // Never cut the candidate off mid-sentence or mid-sketch: the move waits (up to OVERTIME_MS) for a pause, and
      // the overrun comes out of the next phase
      this.forceDue ??= now;
      const busy =
        this.candidateSpeaking ||
        this.agentSpeaking ||
        now < this.playUntil ||
        this.toolsInFlight > 0 ||
        (!!s.whiteboard?.open && now - this.boardChangedAt < 8_000);
      // "wrap" (flexible timing near its limit) goes straight to the wrap-up, whatever phase is running
      if (!busy || now - this.forceDue >= OVERTIME_MS) return void (await this.transition("forced", due === "wrap"));
    }
    this.flushReply();
    // Whiteboard: once they've stopped drawing for a moment, the agent sees the sketch and can ask about it
    if (
      s.whiteboard?.open &&
      this.boardPending &&
      now - this.boardChangedAt > BOARD_SETTLE_MS &&
      !this.candidateSpeaking &&
      !this.agentSpeaking
    ) {
      const change = this.boardChange;
      this.pushBoard();
      this.wake(
        "board",
        `Harness: the candidate paused drawing. Latest change: ${untrusted("whiteboard_change", change || "edits")}. Ask one specific question about what they drew, by name, or let them continue if they said they're still working.`,
      );
    }
    // From text chat, keep trying to bring voice back
    if (s.fallback && this.client && !this.phonic && !this.connecting && now - this.lastRecover > RECOVER_MS) {
      this.lastRecover = now;
      void this.connectPhonic("recover");
    }
    // Silent work: coding, or sketching on the whiteboard
    const working = phaseOf(s.state) === "coding" || !!s.whiteboard?.open;
    // Idle nudges back off (2.5, 5, 10 min…) so a thinking candidate isn't nagged; speaking resets the ladder. In voice
    // standby only the first one reopens the (billed) conversation
    if (
      working &&
      s.state.since !== null &&
      !this.agentSpeaking &&
      !this.candidateSpeaking &&
      (!this.standby || this.nudges === 0) &&
      now - this.lastActivity > IDLE_MS * 2 ** this.nudges
    ) {
      this.lastActivity = now;
      this.nudges++;
      this.wake(
        "idle",
        `Harness: the candidate hasn't spoken or changed anything for a few minutes. Check in gently in one sentence, e.g. "Take your time. Want to talk me through where you are?" Offer a hint (${s.state.hints.length ? `${s.state.hints.length} given so far` : "none given yet"}) only if they say they're stuck.`,
      );
    }
    const quiet = now - this.lastSpeech; // typing is silent work: only speech keeps the conversation open
    if (
      working &&
      this.ready &&
      !this.paused &&
      !this.agentSpeaking &&
      !this.candidateSpeaking &&
      !this.toolsInFlight &&
      !this.queuedReply &&
      quiet > STANDBY_MS
    )
      this.enterStandby();
    if (this.standby && !this.warmed) void this.warm();
    if (now % 5000 < 1000) this.sendClock();
    if (now - this.flushedAt > FLUSH_MS) await this.flush();
  }

  /** Moves to the next phase (approved by the harness, or forced by the clock) and re-briefs the agent. Returns the new phase. */
  async transition(reason: "approved" | "forced", toWrapup = false): Promise<PhaseId | null> {
    const s = this.s!;
    const room = this.room!;
    const from = phaseOf(s.state);
    if (!from) return null;
    const now = Date.now();
    this.forceDue = null;
    // One step, or (flexible timing out of time) every step to the last phase; each logged for the timeline
    do {
      const was = phaseOf(s.state);
      s.state = advance(
        s.state,
        now,
        room.plan.claims.map((c) => c.id),
      );
      this.log({ at: now, type: "phase", from: was, to: phaseOf(s.state), reason });
    } while (toWrapup && !isOver(s.state) && s.state.index < s.state.phases.length - 1);
    const to = phaseOf(s.state);
    this.sendClock();
    if (!to || isOver(s.state)) return (void (await this.finish("completed")), null);
    await this.prepare(to);
    this.checkpointDirty = true;
    void this.persist().catch((e) => this.fail("persist", e));
    void this.bookkeep();
    if (s.fallback) {
      void this.textReply(
        `${phaseBrief(to, this.promptCtx(), s.state, now)}\nSay one natural transition sentence and begin.`,
      );
      return to;
    }
    this.brief(to);
    if (reason === "forced")
      this.wake(
        "phase",
        `Harness: time is up for ${PHASES[from].label}. Say one short transition sentence and start ${PHASES[to].label}.`,
      );
    return to;
  }

  forceDue: number | null = null;
  boardChange = "";

  /**
   * Time is nearly up in this phase: the agent tells the candidate at the next natural pause. The note goes into its
   * context right away (so its next reply mentions it even if the candidate is mid-answer), and a wake makes it say
   * so if nobody is talking (silent coding or drawing).
   */
  warnTime(now: number) {
    const s = this.s!;
    const phase = phaseOf(s.state)!;
    this.log({ at: now, type: "warning", phase });
    if (s.state.limit) {
      // Flexible timing: one heads-up that the interview is nearly at its limit
      s.state = { ...s.state, capWarned: true };
      const note = `Harness: the interview is close to its time limit: wrap-up starts in about two minutes. At the next natural pause (never cut them off), tell the candidate in one short sentence that we have a couple of minutes left before we wrap up, and bring this part to a close.`;
      if (s.fallback) return void this.textReply(note);
      this.sendPhonic({ type: "add_system_message", system_message: note });
      return this.wake(
        "warning",
        "Harness: tell the candidate about the time now, in one short sentence, then continue.",
      );
    }
    s.state = { ...s.state, warned: true };
    const secs = timeLeft(s.state, now).phase;
    const left =
      secs >= 90 ? `about ${Math.round(secs / 60)} minutes` : secs > 50 ? "about a minute" : "less than a minute";
    const last = s.state.index === s.state.phases.length - 1;
    const note = `Harness: ${left} left in the ${PHASES[phase].label} phase${last ? ", the last one" : ""}. At the next natural pause (never cut them off), tell the candidate in one short sentence, e.g. "We have ${left} left for this part," and steer toward finishing it${phase === "coding" ? ": ask them to explain where they are and the complexity of their approach" : ""}.`;
    if (s.fallback) return void this.textReply(note);
    this.sendPhonic({ type: "add_system_message", system_message: note });
    this.wake("warning", "Harness: tell the candidate about the time now, in one short sentence, then continue.");
  }

  /**
   * Prompts the agent without candidate speech, rate-limited unless urgent. If the agent is talking, running a tool
   * or the candidate is speaking, the reply waits for a quiet moment (and is dropped if the candidate speaks first),
   * so the interviewer never talks over itself or answers twice.
   */
  wake(why: Wake, text: string, again = false) {
    const s = this.s!;
    const now = Date.now();
    if (!canWake(s.state, why, now) || this.paused) return;
    s.state = { ...s.state, lastWake: now };
    this.log({ at: now, type: "wake", why });
    if (s.fallback) return void this.textReply(text);
    if (this.standby) void this.resume("wake");
    if (!this.ready) return void (this.pendingWake = { why, text, again });
    this.queuedReply = { text, again };
    this.flushReply();
  }
  queuedReply: { text: string; again?: boolean } | null = null;

  flushReply() {
    if (!this.queuedReply || !this.ready || this.paused) return;
    if (this.agentSpeaking || this.candidateSpeaking || this.toolsInFlight) return;
    const { text, again } = this.queuedReply;
    this.queuedReply = null;
    this.pushWorkspace(); // a wake (idle, board, warning) replies about their latest code or sketch, not a stale one
    // Back after a drop with a question still open: ask exactly that one again, without waiting for the model
    const question = again && pendingQuestion(this.s!.transcript);
    if (question) return this.sendPhonic({ type: "say", text: `Welcome back. ${question}`.slice(0, 1000) });
    this.sendPhonic({ type: "generate_reply", system_message: text });
  }

  /**
   * The phase clock runs only while the interview can actually happen: candidate connected, interviewer ready (or
   * the text fallback is on), and no proctoring pause. Called whenever any of those change.
   */
  syncClock() {
    const s = this.s;
    if (!s || this.ending) return;
    const now = Date.now();
    const go = !!this.client && (this.ready || this.standby || this.resuming || s.fallback) && !this.paused;
    const was = s.state.since !== null;
    s.state = go ? run(s.state, now) : pause(s.state, now);
    if (go !== was) this.sendClock();
  }

  sendClock() {
    const s = this.s;
    if (!s) return;
    const t = timeLeft(s.state, Date.now());
    this.send({
      t: "clock",
      index: s.state.index,
      phases: s.state.phases.map((p) => ({ id: p.id, label: PHASES[p.id].label, seconds: p.seconds })),
      phaseLeft: t.phase,
      totalLeft: t.total,
      running: s.state.since !== null,
      flexible: !!s.state.limit,
    });
  }

  // ── Browser messages ──────────────────────────────────────────────────────────────────────────────────────────────

  sendAudio(frame: Uint8Array) {
    this.sendPhonic({
      type: "audio_chunk",
      audio: Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength).toString("base64"),
    });
  }

  // ── Voice standby ─────────────────────────────────────────────────────────────────────────────────────────────────

  standby = false;
  resuming = false;
  preroll: Uint8Array[] = [];
  loud = 0;

  /** In standby: keep a short pre-roll and wake on sustained speech energy. */
  listen(frame: Uint8Array) {
    this.preroll.push(frame.slice());
    // While the conversation reopens, keep everything they say (up to 10 s) so it's replayed whole once ready
    if (this.preroll.length > (this.resuming ? 250 : PREROLL_FRAMES)) this.preroll.shift();
    if (!this.standby) return; // already resuming: just buffering
    const pcm = new Int16Array(frame.buffer, frame.byteOffset, frame.byteLength >> 1);
    let sum = 0;
    for (const v of pcm) sum += v * v;
    this.loud = Math.sqrt(sum / Math.max(1, pcm.length)) > SPEECH_RMS ? this.loud + 1 : 0;
    if (this.loud >= SPEECH_FRAMES) void this.resume("speech");
  }

  /** Closes the (billed) conversation during silent work; the clock keeps running. */
  enterStandby() {
    this.standby = true;
    this.loud = 0;
    this.preroll = [];
    this.log({ at: Date.now(), type: "session", what: "standby" });
    this.closePhonic();
    void this.warm(); // a handshake ready for the moment they speak
    void this.bookkeep(); // the conversation that resumes is primed with an up-to-date summary
  }

  /** Until the new conversation is ready (onReady), mic audio goes to the pre-roll and is replayed then. */
  async resume(why: "speech" | "wake") {
    if (!this.standby) return;
    this.standby = false;
    this.resuming = true;
    this.log({ at: Date.now(), type: "session", what: "resumed", detail: `voice: ${why}` });
    await this.connectPhonic("resume");
  }

  /** Mic frames in arrival order: local dev hands binary frames over as Blobs (async to read), production as ArrayBuffers. */
  audioChain: Promise<void> = Promise.resolve();

  heardAt = 0; // when the page last sent anything
  beatAt = 0; // when the tick last saved and pushed the alarm on
  lastN = 0; // the last numbered action from this page: one sent again after a drop is only done once
  pings = false; // it sends heartbeats, so silence means it's gone (pages from before heartbeats don't)
  skipAudio = false; // the rest of a sentence that began before this page connected

  async onClient(data: string | ArrayBuffer | Blob) {
    this.heardAt = Date.now();
    const s = this.s;
    if (!s) return;
    if (typeof data !== "string") {
      // Mic audio: 16 kHz PCM16, at most 40 ms per chunk (Phonic's limit). Silence while proctoring holds the room.
      this.audioChain = this.audioChain.then(async () => {
        if (s.fallback) return;
        const buf = data instanceof Blob ? await data.arrayBuffer() : data;
        if (!buf.byteLength) return; // Phonic rejects blank chunks
        const frame = this.paused ? this.silence : new Uint8Array(buf, 0, Math.min(buf.byteLength, 1280) & ~1);
        if (this.standby || (this.resuming && !this.ready)) return this.listen(frame);
        if (this.ready) this.sendAudio(frame);
      });
      return this.audioChain;
    }
    const m = JSON.parse(data) as Record<string, unknown>;
    const now = Date.now();
    if (m.t !== "ping" && typeof m.n === "number") {
      if (m.n <= this.lastN) return;
      this.lastN = m.n;
    }
    switch (m.t) {
      case "ping":
        this.pings = true;
        return this.send({ t: "pong", n: m.n });
      case "code": {
        // Sent again after a reconnect: not over a problem that has since been switched
        if (m.problem && m.problem !== s.state.assigned.problem) return;
        if (typeof m.code !== "string" || !Object.hasOwn(LANGUAGES, String(m.language))) return;
        // Only the languages this problem offers (an environment problem has exactly one)
        const offered = this.problem(s.state.assigned.problem);
        if (offered && !(String(m.language) in this.starters(offered))) return;
        const code = m.code.slice(0, 100_000);
        if (s.code?.code === code && s.code.language === m.language) return;
        s.code = { language: m.language as Language, code };
        this.lastActivity = now;
        this.persistSoon(false); // a restart mustn't lose the last edits
        return this.log({ at: now, type: "code", language: s.code.language, code });
      }
      case "run": {
        this.lastActivity = now;
        const r = await this.execute("candidate", "visible");
        if (typeof r === "string") return;
        // Context, not a wake: they're debugging, and interrupting that is the worst moment. The agent knows the result
        // when they next speak (or the idle check-in fires)
        this.pushWorkspace();
        this.sendPhonic({
          type: "add_system_message",
          system_message: `Harness: the candidate ran the examples: ${r.passed}/${r.total} passed (${r.status})${
            r.passed < r.total
              ? `, failing ${r.cases
                  .filter((c) => !c.passed)
                  .map((c) => c.name)
                  .join(
                    ", ",
                  )}. If they ask for help, ask a question that helps them find the bug themselves; don't point at the fix`
              : ""
          }.`,
        });
        return;
      }
      case "board": {
        if (!Array.isArray(m.elements) || !Array.isArray(m.raw)) return;
        if (m.design && m.design !== s.whiteboard?.topic) return;
        const elements = (m.elements as BoardElement[]).slice(0, 500);
        const next = sceneOf(elements);
        const change = sceneChange(this.scene, next);
        this.scene = next;
        s.board = { elements, raw: (m.raw as unknown[]).slice(0, 500) };
        this.lastActivity = now;
        this.persistSoon(false);
        this.log({ at: now, type: "board", elements: s.board.raw, change });
        this.boardChangedAt = now;
        // Not a wake yet: interrupting someone mid-sketch is the worst moment. onTick asks once they've paused
        if (change) {
          this.boardPending = true;
          this.boardChange = change.slice(0, 600);
        }
        return;
      }
      case "snapshot":
        return this.snapshots.get(String(m.id))?.(typeof m.png === "string" && m.png.length < 2_000_000 ? m.png : null);
      case "paste":
        return this.log({
          at: now,
          type: "paste",
          chars: Math.max(0, Math.round(Number(m.chars) || 0)),
          // The editor reports its own pastes (size against the final code is the integrity signal)
          ...(m.into === "editor" && { into: "editor", lines: Math.max(0, Math.round(Number(m.lines) || 0)) }),
        });
      case "integrity":
        return this.onIntegrity(
          String(m.signal).slice(0, 40),
          m.detail ? String(m.detail).slice(0, 200) : undefined,
          !!m.hard,
          !!m.cleared,
        );
      case "chat":
        if (!s.fallback || typeof m.text !== "string" || !m.text.trim()) return;
        this.lastActivity = now;
        // Same as a spoken line: counts as heard, and can ask for (or confirm) a skip
        s.state = heard(s.state);
        await this.onCandidateLine(m.text.slice(0, 2000), now);
        await this.utter("candidate", m.text.slice(0, 2000), now);
        this.log({ at: now, type: "chat", role: "candidate", text: m.text.slice(0, 2000) });
        return this.textReply();
      case "end":
        this.log({ at: now, type: "session", what: "ended", detail: "candidate ended the interview" });
        return this.finish("ended by candidate");
    }
  }

  /**
   * Proctoring signals. Hard violations (full-screen exit, extra monitor, face absent too long) pause the clock and
   * silence the mic until the browser reports them cleared; soft ones are only logged for the report.
   */
  onIntegrity(signal: string, detail: string | undefined, hard: boolean, cleared: boolean) {
    const now = Date.now();
    this.log({ at: now, type: "integrity", signal: cleared ? `${signal} cleared` : signal, detail, hard });
    if (!hard) return;
    // Several can be wrong at once (a rejoin without full screen and a stopped share): paused until all are fixed
    if (cleared) this.hard.delete(signal);
    else this.hard.add(signal);
    const reason = this.hard.values().next().value ?? null;
    if (reason === this.paused) return;
    if (reason) {
      const first = !this.paused;
      this.paused = reason;
      this.syncClock();
      if (first) {
        this.log({ at: now, type: "session", what: "paused", detail: reason });
        capture(this.room!.id, "interview paused", { kind: "ai", reason, $process_person_profile: false });
      }
      this.send({ t: "paused", reason });
      this.send({ t: "flush" });
      this.sendClock();
    } else {
      this.paused = null;
      this.syncClock();
      this.log({ at: now, type: "session", what: "resumed", detail: signal });
      this.send({ t: "resumed" });
      this.sendClock();
      this.wake(
        "integrity",
        "Harness: the interview was paused briefly by proctoring and has resumed. Say one short sentence to continue where you left off; don't accuse the candidate.",
        true, // the pause cut the interviewer off: an unanswered question is asked again
      );
    }
  }

  hard = new Set<string>(); // hard proctoring violations in force

  // ── Text fallback ─────────────────────────────────────────────────────────────────────────────────────────────────

  async textReply(system?: string) {
    const s = this.s!;
    const phase = phaseOf(s.state);
    if (!phase || this.ending) return;
    this.send({ t: "state", agent: "thinking" });
    const notes = this.steerNotes.splice(0);
    const reply = await textTurn({
      prompt: this.prompt(phase),
      transcript: s.transcript.slice(-24),
      system: [...notes, system].filter(Boolean).join("\n\n") || undefined,
      tools: this.phaseTools(phase).flatMap((t) => ("tool_schema" in t ? [t.tool_schema] : [])),
      runTool: (name, args) => this.runTool(crypto.randomUUID(), name, args),
    });
    this.send({ t: "state", agent: "listening" });
    const text = reply || "Sorry, I didn't catch that. Could you say it again?";
    const now = Date.now();
    this.log({ at: now, type: "chat", role: "agent", text });
    this.send({ t: "chat", role: "agent", text });
    await this.utter("agent", text, now);
  }

  // ── Ending ────────────────────────────────────────────────────────────────────────────────────────────────────────

  /** end_interview: let the goodbye finish playing before hanging up. */
  async endAfterGoodbye() {
    this.leaving = true;
    const deadline = Date.now() + GOODBYE_MS;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await wait(1500); // the call can arrive before the goodbye's first audio
    // Still being generated, or generated and still playing in the browser
    while (Date.now() < deadline && (this.agentSpeaking || Date.now() < this.playUntil + 500)) await wait(250);
    await this.finish("completed");
  }
  leaving = false;
  playUntil = 0; // when the browser will have played all the interviewer audio sent so far

  /** Ends the interview once. If anything throws, the flags reset so the alarm or the End button can try again. */
  async finish(reason: string) {
    if (this.ending || this.finishing || !this.s || !this.room) return;
    this.checkpointDirty = true;
    this.finishing = true; // ending is set once the last bookkeeping pass is in
    this.s.finishing = reason;
    try {
      // A restart mid-way still ends it, for the same reason. Best effort: a failed save mustn't stop the ending
      await this.ctx.storage.put("saved", this.s).catch((e) => this.fail("persist", e));
      await this.close(reason);
    } catch (e) {
      this.fail("finish", e);
      this.finishing = false;
      this.ending = false;
      // The clock and voice are already stopped: retry on an alarm, even with the candidate still on the page
      this.retryFinish = reason;
      await this.ctx.storage.setAlarm(Date.now() + 30_000).catch(() => {});
    }
  }
  retryFinish: string | null = null;

  async close(reason: string) {
    const s = this.s!;
    const room = this.room!;
    this.stopTimer();
    this.closePhonic(); // nothing more is said; the goodbye has played
    // In parallel (the candidate is waiting on this): a last bookkeeping pass over the closing lines, so the evaluator
    // gets their evidence too (bounded: it's best effort), and a final hidden-test run on the last code
    const [, finalRun] = await Promise.all([
      Promise.race([this.bookkeep().then(() => this.bookkeep()), new Promise((r) => setTimeout(r, 20_000))]),
      this.finalRun(),
    ]);
    this.ending = true;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    const now = Date.now();
    // Close the clock on whatever phase was running, and mark unprobed claims
    while (!isOver(s.state) && phaseOf(s.state) !== null) {
      const from = phaseOf(s.state);
      s.state = advance(
        s.state,
        now,
        room.plan.claims.map((c) => c.id),
      );
      this.log({ at: now, type: "phase", from, to: phaseOf(s.state), reason: "end" });
    }
    if (finalRun) this.log(finalRun);
    const metrics = this.sealMetrics();
    this.log({ at: Date.now(), type: "session", what: "ended", detail: reason });
    this.closePhonic();
    // The tail of the event log must land before storage is wiped: retry a failed flush a few times
    for (let i = 0; i < 3; i++) {
      await this.flush();
      if (!this.events.length) break;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
    if (this.events.length) throw new Error("event log flush failed");
    await this.env.MEDIA.put(
      `iv/${room.id}/final.json`,
      JSON.stringify({
        code: s.code,
        board: s.board?.raw ?? null,
        scene: this.scene,
        state: s.state,
        summary: s.summary,
      }),
      { httpMetadata: { contentType: "application/json" } },
    );
    await finishAi(room.id, s.transcript, s.state, reason);
    capture(room.id, "interview completed", {
      kind: "ai",
      reason,
      minutes: Math.round((now - s.state.startedAt) / 60_000),
      phases: s.state.log.length,
      hints: s.state.hints.length,
      runs: s.state.runs.length,
      $process_person_profile: false,
    });
    if (metrics) capture(room.id, "interview metrics", { kind: "ai", ...metrics, $process_person_profile: false });
    await this.ctx.storage.deleteAll();
    this.send({ t: "ended" });
    try {
      this.client?.close(1000, "ended");
    } catch {}
    this.client = null;
  }
  lastCodeAt: number | null = null;
  finishing = false;

  /**
   * Final hidden-test run on the last code, so the evaluator has it even if the agent never ran them. Null when there's
   * nothing new to test, or the sandbox is down (an outage isn't a failing candidate).
   */
  async finalRun(): Promise<IvEvent | null> {
    const s = this.s!;
    if (!s.state.assigned.problem || !s.code) return null;
    if (s.state.runs.some((r) => r.suite === "hidden" && r.at > (this.lastCodeAt ?? 0))) return null;
    const p = this.problem(s.state.assigned.problem);
    // Untouched starter code has nothing to test
    if (!p || s.code.code.trim() === (this.starters(p)[s.code.language] ?? "").trim()) return null;
    const r = await runSuite(s.code.language, s.code.code, p.hidden, "hidden");
    if (r.status === "unavailable") return null;
    return { at: Date.now(), type: "run", by: "agent", language: s.code.language, result: { ...r, final: true } };
  }

  stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ── Metrics ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Counts one event (lib/ai-interview/metrics.ts). Measuring never breaks an interview. */
  measure(type: string, e: Seen = {}, at = Date.now()) {
    if (!this.s) return;
    try {
      observe((this.s.metrics ??= newMetrics()), type, e, at);
    } catch (err) {
      console.error("metrics", String(err));
    }
  }

  /** The finished numbers, put into the state so they're stored with it. Null if they can't be worked out. */
  sealMetrics() {
    try {
      const s = this.s!;
      const metrics = summarizeMetrics(s.metrics ?? newMetrics(), {
        competencies: new Set(s.state.notes.map((n) => n.rubric)).size,
        rubric: this.room!.config.rubric.length,
        claims: Object.values(s.state.claims).filter((c) => c.status !== "not_reached").length,
      });
      s.state = { ...s.state, metrics } as HarnessState;
      return metrics;
    } catch (err) {
      console.error("metrics", String(err));
      return null;
    }
  }

  // ── Plumbing ──────────────────────────────────────────────────────────────────────────────────────────────────────

  send(msg: object) {
    try {
      this.client?.send(JSON.stringify(msg));
    } catch {
      // closing
    }
  }

  log(e: IvEvent) {
    this.events.push(e);
    if (e.type === "code") this.lastCodeAt = e.at;
  }

  /** Appends the buffered events to the session's log in R2 (one object per flush, read back in order). */
  async flush() {
    this.flushedAt = Date.now();
    if (!this.events.length || !this.room) return;
    const batch = this.events;
    this.events = [];
    const key = `iv/${this.room.id}/events/${String(Date.now()).padStart(15, "0")}-${this.flushSeq++}.jsonl`;
    await this.env.MEDIA.put(key, batch.map((e) => JSON.stringify(e)).join("\n") + "\n", {
      httpMetadata: { contentType: "application/x-ndjson" },
    }).catch((e) => {
      console.error("event flush", String(e));
      this.events = [...batch, ...this.events]; // keep them for the next try
    });
  }

  /** After a reconnect: put the problem, their code and the whiteboard back where they were. */
  restoreWorkspace() {
    const s = this.s!;
    const p = this.problem(s.state.assigned.problem);
    if (p) this.send({ t: "problem", problem: publicProblem(p), starter: this.starters(p), code: s.code });
    // A run still going reports when it's done; otherwise the last results come back with the editor
    if (this.running) this.send({ t: "running", ...this.running });
    else if (p && s.run?.problem === p.id) this.send({ t: "run", result: s.run.result });
    const w = s.whiteboard;
    if (w?.open)
      this.send({
        t: "design",
        design: { id: w.topic, title: w.topic, prompt: "", requirements: w.requirements },
        elements: s.board?.raw ?? [],
      });
    else this.send({ t: "board-close" }); // closed while they were away
    if (s.board) this.scene = sceneOf(s.board.elements);
    if (s.fallback) for (const l of s.transcript.slice(-30)) this.send({ t: "chat", role: l.role, text: l.text });
  }

  fail(where: string, err: unknown) {
    console.error(JSON.stringify({ msg: "interview room error", where, error: String(err) }));
    this.log({ at: Date.now(), type: "session", what: "error", detail: `${where}: ${String(err)}`.slice(0, 300) });
  }
}
