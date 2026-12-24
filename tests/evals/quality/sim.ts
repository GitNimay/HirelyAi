/**
 * The real InterviewRoom, driven without a call: a fake Phonic socket records what the room sends (config, tools,
 * system messages, tool outputs) and the voice model answers through Phonic's stateless /v1/responses. Prompts, tools,
 * gates, confirmations, bookkeeping and steering are all the product's own code, so a later change to them is measured
 * without touching this file. If the room's wiring changes, adapt it HERE only: makeContext (what the room is given),
 * onSend (what it sends Phonic) and toRequest (how that becomes a /responses request).
 * Needs the `cloudflare:workers` mock from quality.eval.ts.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { env } from "cloudflare:workers";
import { InterviewRoom } from "@/worker/ai-interview-room";
import { defaultConfig, type HarnessState, type Plan } from "@/lib/ai-interview/harness";
import { fallbackProblems } from "@/lib/ai-interview/problem-bank";

export const creds = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .map((l) => l.trim().match(/^([A-Z0-9_]+)=(.*)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2].replace(/^"(.*)"$/, "$1")]),
);

// ── Virtual interview clock (one per conversation, so they can run side by side) ─────────────────────────────────────
export const clock = new AsyncLocalStorage<{ t: number }>();
const realNow = Date.now.bind(Date);
export const installClock = () => void (Date.now = () => clock.getStore()?.t ?? realNow());
export const T0 = 1_700_000_000_000;
/** About 150 words a minute. */
export const speechMs = (text: string) => (text.split(/\s+/).filter(Boolean).length / 150) * 60_000;
export const pass = (ms: number) => {
  const c = clock.getStore();
  if (c) c.t += ms;
};

// ── Bindings the room touches ────────────────────────────────────────────────────────────────────────────────────────
const statement = {
  bind: () => statement,
  run: async () => ({ meta: { changes: 0 } }),
  first: async () => null,
  all: async () => ({ results: [] }),
};
Object.assign(env, {
  ...creds,
  POSTHOG_KEY: "",
  DB: { prepare: () => statement, batch: async () => [] },
  MEDIA: { put: async () => {}, get: async () => null },
});

// ── Variants and the voice model ─────────────────────────────────────────────────────────────────────────────────────
/** "prod" sends whatever model and intelligence level the room's own config carries (none today). */
export const VARIANTS: Record<string, { model?: string; level?: string }> = {
  prod: {},
  "1.1-standard": { model: "phonic-1.1", level: "standard" },
  "1.1-high": { model: "phonic-1.1", level: "high" },
};

export type ToolCall = { tool_call_id: string; tool: { name: string }; request_body?: Record<string, unknown> };
export type Response = { text: string; tool_calls: ToolCall[]; action?: { type: string } };
export const usage = { responses: 0, max: Number(process.env.QUALITY_MAX ?? 2500), latency: [] as number[] };
/** Set on a billing or limit refusal: everything stops. */
export class Stop extends Error {}

export async function voice(body: object, n: number, latency: number[]): Promise<Response[]> {
  if (usage.responses + n > usage.max) throw new Stop(`response budget of ${usage.max} reached`);
  for (let attempt = 0; ; attempt++) {
    const t0 = performance.now();
    const res = await fetch("https://api.phonic.ai/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${creds.PHONIC_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, num_responses: n }),
      signal: AbortSignal.timeout(90_000),
    }).catch(() => null);
    if (res?.ok) {
      // Only single-sample requests are comparable with each other
      if (n === 1) latency.push(performance.now() - t0);
      usage.responses += n;
      return ((await res.json()) as { responses: Response[] }).responses;
    }
    const detail = res ? (await res.text()).slice(0, 300) : "no response";
    const retry = !res || res.status === 429 || res.status >= 500;
    if (!retry || attempt >= 6) {
      const message = `phonic ${res?.status ?? "-"}: ${detail}`;
      if (res && [401, 402, 403, 429].includes(res.status)) throw new Stop(message);
      throw new Error(message);
    }
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
  }
}

// ── The room ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Fixture = {
  job: { title: string; company: string; level: string; description: string };
  candidate: { name: string; role: string; years: number; skills: string[] };
  claims: Plan["claims"];
};
/** What roomContext() would return for this candidate. */
function makeContext(f: Fixture, state: HarnessState | null) {
  return {
    id: "quality-eval",
    status: "onboarded",
    jobId: "job",
    applicantId: "applicant",
    posterId: "poster",
    config: defaultConfig("mid"),
    plan: { claims: f.claims, problems: fallbackProblems("medium", 3) },
    state,
    job: f.job,
    candidate: f.candidate,
    faq: {
      role: `${f.job.title} (${f.job.level})`,
      location: "Pune, India",
      workplace: "Hybrid",
      pay: "Not disclosed; the hiring team can discuss it",
      next_steps: `The hiring team at ${f.job.company} reviews the interview and will be in touch.`,
    } as Record<string, string>,
  };
}

type Tool = Record<string, unknown> & {
  type: string;
  name?: string;
  tool_schema?: { function: { name: string; description: string; parameters: unknown } };
};
type Item =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; tool_calls?: ToolCall[] }
  | { type: "tool_call_output"; tool_call_id: string; response_body: unknown };

export type Turn = {
  /** All interviewer speech in this turn (before and after tool calls). */
  text: string;
  calls: { name: string; args: unknown; speech: string }[];
  silent: boolean;
  phase: string | null;
  /** Reading out a coding problem: left out of the length numbers. */
  problemRead: boolean;
};

export class Sim {
  room: InterviewRoom;
  input: Item[] = [];
  system = "";
  tools: Tool[] = [];
  registry = new Map<string, Tool>();
  config: Record<string, unknown> = {};
  replyDue = false;
  said: string[] = [];
  ended = false;
  latency: number[] = [];
  introduce = false; // a new problem is on screen and hasn't been introduced

  constructor(
    readonly variant: { model?: string; level?: string },
    fixture: Fixture,
    state: HarnessState | null = null,
  ) {
    const ctx = {
      storage: {
        get: async () => undefined,
        put: async () => {},
        deleteAlarm: async () => {},
        setAlarm: async () => {},
        deleteAll: async () => {},
      },
      waitUntil: (p: Promise<unknown>) => void p.catch(() => {}),
    };
    this.room = new InterviewRoom(ctx as unknown as DurableObjectState, env);
    this.room.room = makeContext(fixture, state) as unknown as InterviewRoom["room"];
    // No real tick, billing standby, pre-warmed sockets or hang-up timers: the simulation drives those itself
    this.room.timer = 1 as unknown as ReturnType<typeof setInterval>;
    this.room.enterStandby = () => {};
    this.room.warm = async () => {};
    this.room.endAfterGoodbye = async () => {};
  }

  get s() {
    return this.room.s!;
  }

  private socket() {
    return {
      readyState: 1,
      accept() {},
      close() {},
      addEventListener() {},
      send: (data: string) => this.onSend(JSON.parse(data)),
    } as unknown as WebSocket;
  }

  private onSend(m: Record<string, unknown> & { type: string }) {
    const named = (t: Tool) => t.tool_schema?.function.name ?? t.name ?? "";
    switch (m.type) {
      case "config":
        this.config = m;
        this.system = String(m.system_prompt ?? this.system);
        this.tools = (m.tools as Tool[]) ?? [];
        for (const t of this.tools) this.registry.set(named(t), t);
        return;
      case "update_system_prompt":
        return void (this.system = String(m.system_prompt));
      case "update_tools_subset":
        this.tools = (m.tools as (Tool | string)[]).flatMap((t) =>
          typeof t === "string" ? (this.registry.get(t) ?? []) : [t],
        );
        return;
      // /responses has no system role: stage directions stay in order, as the "Harness:" messages the prompt names
      case "add_system_message":
        return void this.input.push({ role: "user", text: String(m.system_message) });
      case "generate_reply":
        this.replyDue = true;
        if (m.system_message) this.input.push({ role: "user", text: String(m.system_message) });
        return;
      case "say":
        return void this.said.push(String(m.text));
      case "tool_call_output":
        return void this.input.push({
          type: "tool_call_output",
          tool_call_id: String(m.tool_call_id),
          response_body: m.output,
        });
      case "reset":
        return void (this.input = []);
    }
  }

  private deliver(m: object) {
    return this.room.onPhonic(this.room.phonic!, JSON.stringify(m));
  }

  /** Joins the way a browser does, so the room builds its own saved state, prompt and config. */
  async connect() {
    this.room.client = { send() {}, close() {} } as unknown as WebSocket;
    this.room.warmed = { ws: this.socket(), at: Date.now() };
    await this.room.onConnect();
    for (let i = 0; !this.room.phonic && i < 100; i++) await new Promise((r) => setTimeout(r, 5));
    await this.deliver({ type: "ready_to_start_conversation" });
  }

  toRequest() {
    const custom = this.tools.filter((t) => t.tool_schema);
    const model = this.variant.model ?? (this.config.model as string | undefined);
    const level = this.variant.level ?? (this.config.intelligence_level as string | undefined);
    return {
      system_prompt: this.system,
      // generate_welcome_message: the model speaks first; /responses needs something to answer
      input: this.input.length ? this.input : [{ role: "user" as const, text: "Hello?" }],
      voice_id: this.config.voice_id,
      tool_definitions: custom.map((t) => ({
        ...t.tool_schema!.function,
        strict: undefined,
        // Phonic's live defaults for a WebSocket tool, unless the room sets the flag
        require_speech_before_tool_call: t.require_speech_before_tool_call ?? true,
        forbid_speech_after_tool_call: t.forbid_speech_after_tool_call ?? false,
        forbid_tool_call_after_speech: t.forbid_tool_call_after_speech ?? false,
        allow_tool_chaining: t.allow_tool_chaining ?? true,
      })),
      tools: this.tools.filter((t) => !t.tool_schema),
      ...(model && { model }),
      ...(level && { intelligence_level: level }),
    };
  }

  private async speak(text: string) {
    if (!text.trim()) return;
    await this.deliver({ type: "assistant_started_speaking" });
    await this.deliver({ type: "audio_chunk", audio: "", text });
    pass(speechMs(text));
    await this.deliver({ type: "assistant_finished_speaking" });
  }

  /** The candidate's finished utterance, with the events Phonic sends around it. */
  async hear(text: string) {
    await this.deliver({ type: "user_started_speaking" });
    pass(speechMs(text));
    await this.tick();
    await this.deliver({ type: "user_finished_speaking" });
    this.input.push({ role: "user", text });
    await this.deliver({ type: "input_text", text });
    pass(1500);
  }

  /** One interviewer turn: the reply, any tool calls run by the room, and what it says after them. */
  async turn(first?: Response): Promise<Turn> {
    const phase = this.s.state.phases[this.s.state.index]?.id ?? null;
    const speech: string[] = [...this.said.splice(0)];
    for (const t of speech) await this.speak(t);
    const calls: Turn["calls"] = [];
    const intro = this.introduce;
    this.introduce = false;
    this.replyDue = false;
    let silent = false;
    for (let round = 0; round < 3; round++) {
      const r = first && round === 0 ? first : (await voice(this.toRequest(), 1, this.latency))[0];
      if (r.action) {
        silent = !speech.length && !r.text;
        await this.deliver({ type: r.action.type });
        break;
      }
      if (r.text) speech.push(r.text);
      if (!r.tool_calls?.length) {
        if (r.text) this.input.push({ role: "assistant", text: r.text });
        await this.speak(r.text);
        break;
      }
      const made = r.tool_calls.map((c) => ({
        tool_call_id: c.tool_call_id,
        tool: { name: c.tool.name },
        request_body: c.request_body,
      }));
      this.input.push({ role: "assistant", text: r.text, tool_calls: made });
      // The API wants each call's output right after it; whatever the room adds meanwhile moves behind the outputs
      const at = this.input.length;
      await this.speak(r.text);
      let stop = true;
      for (const [i, c] of made.entries()) {
        const problem = this.s.state.assigned.problem;
        await this.deliver({
          type: "tool_call",
          tool_call_id: c.tool_call_id,
          tool_name: c.tool.name,
          parameters: c.request_body ?? {},
        });
        if (this.s.state.assigned.problem !== problem) this.introduce = true;
        calls.push({ name: c.tool.name, args: c.request_body, speech: i ? "" : r.text });
        if (c.tool.name === "end_interview") this.ended = true;
        if (!this.registry.get(c.tool.name)?.forbid_speech_after_tool_call) stop = false;
      }
      const added = this.input.splice(at);
      this.input.push(...added.filter((x) => "type" in x), ...added.filter((x) => !("type" in x)));
      if (stop) break;
    }
    const text = speech.join(" ").trim();
    return { text, calls, silent, phase, problemRead: !!text && (intro || this.readsProblem(text)) };
  }

  private readsProblem(text: string) {
    const p = this.room.room!.plan.problems?.find((x) => x.id === this.s.state.assigned.problem);
    if (!p) return false;
    const grams = (t: string) => {
      const w = t.toLowerCase().match(/[a-z0-9]+/g) ?? [];
      return new Set(w.slice(0, -3).map((_, i) => w.slice(i, i + 4).join(" ")));
    };
    const statementGrams = grams(p.statement);
    return [...grams(text)].filter((g) => statementGrams.has(g)).length >= 3;
  }

  /** The bookkeeper runs beside the conversation; its notes reach the interviewer before the turn after. */
  async settle() {
    await this.room.bookkeeping;
  }

  async tick() {
    await this.room.onTick();
  }

  close() {
    for (const t of [this.room.persistTimer, this.room.dropTimer]) if (t) clearTimeout(t);
    this.room.ending = true;
  }
}

/** A conversation on its own virtual clock. */
export const inClock = <T>(run: () => Promise<T>) => clock.run({ t: T0 }, run);
