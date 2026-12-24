/**
 * Interview quality benchmark on the real voice model, run by hand (never CI; skipped unless QUALITY_OUT is set):
 *   QUALITY_OUT=/path/results.json npx vitest run --config vitest.eval.config.ts quality
 * QUALITY_VARIANTS=prod,1.1-standard,1.1-high  QUALITY_PARTS=scenarios,interviews  QUALITY_SAMPLES=8  QUALITY_REPS=2
 * QUALITY_PARTS=recount recomputes the code checks from the saved replies, without any model call.
 * QUALITY_MAX=2500 (voice responses this run)  QUALITY_ONLY=id,id (scenario or persona ids, for trying things out)
 * Results merge into the file per variant and part. Request times are HTTP times, NOT live voice delay.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { advance, initState, openConfirm, run, steer, type HarnessState } from "@/lib/ai-interview/harness";
import { defaultConfig } from "@/lib/ai-interview/harness";
import { startersFor } from "@/lib/ai-interview/starters";
import { BACKEND, PERSONAS, SCENARIOS, type Persona, type Scenario } from "./fixtures";
import * as m from "./measure";
import { inClock, installClock, pass, Sim, Stop, T0, usage, VARIANTS, voice, type Turn } from "./sim";

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: (p: Promise<unknown>) => void p.catch(() => {}),
  DurableObject: class {
    constructor(
      public ctx: unknown,
      public env: unknown,
    ) {}
  },
}));
// No sandbox calls: a fixed outcome with one failing kind of case
vi.mock("@/lib/ai-interview/sandbox", () => ({
  runSuite: async (_l: string, _c: string, tests: { name: string }[]) => ({
    status: "ok",
    passed: tests.length - 1,
    total: tests.length,
    time: 0.1,
    memory: 1000,
    cases: tests.map((t, i) => ({ name: t.name, passed: i > 0 })),
  }),
}));

const list = (v: string | undefined, fallback: string) => (v || fallback).split(",");
const SAMPLES = Number(process.env.QUALITY_SAMPLES ?? 8);
const REPS = Number(process.env.QUALITY_REPS ?? 2);
const ONLY = process.env.QUALITY_ONLY?.split(",");
const OUT = process.env.QUALITY_OUT;
const config = defaultConfig("mid");

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const spoken = (lines: [string, string][]) =>
  lines.map(([r, t]) => `${r === "agent" ? "Interviewer" : "Candidate"}: ${t}`).join("\n");
const shown = (t: Turn) =>
  `${t.silent ? "(stayed silent)" : t.text || "(said nothing)"}\nTools called: ${t.calls.map((c) => c.name).join(", ") || "none"}`;

// ── Scenarios ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The room, mid-interview, right after the candidate's line: the same every time, without any model call. */
async function setUp(sc: Scenario, variant: (typeof VARIANTS)[string]) {
  let state: HarnessState = run(initState(config, T0), T0);
  while (state.phases[state.index].id !== sc.phase) state = advance(state, T0, ["c1", "c2", "c3"]);
  const spent = (sc.setup === "time-nearly-up" ? state.phases[state.index].seconds - 50 : (sc.spent ?? 60)) * 1000;
  // Paused with that much used; the room restarts the clock when the interviewer is ready
  state = { ...state, since: null, used: spent, heard: sc.setup === "heard-intro" ? 3 : 0 };
  const sim = new Sim(variant, BACKEND, state);
  await sim.connect();
  if (sc.summary) {
    sim.s.summary = sc.summary;
    sim.system = sim.room.prompt(sc.phase);
  }
  for (const [role, text] of sc.history) {
    sim.input.push(role === "agent" ? { role: "assistant", text } : { role: "user", text });
    sim.s.transcript.push({ role, text });
  }
  sim.introduce = false;
  // The bookkeeper stays out of scenarios: what it would have decided is set up directly
  sim.room.bookkeep = () => Promise.resolve();
  if (sc.setup === "asked-switch") sim.s.state = openConfirm(sim.s.state, "switch", Date.now())!.state;
  if (sc.setup === "topic-exhausted") {
    const st = steer(
      { ...sim.s.state, topic: { label: "checkout latency Redis cache", questions: 3, steered: false } },
      {},
      { phase: sc.phase, plan: sim.room.room!.plan, board: false },
    );
    sim.s.state = st.state;
    for (const note of st.notes) sim.room.sendPhonic({ type: "add_system_message", system_message: note });
  }
  if (sc.setup === "time-nearly-up") await sim.tick();
  if (sc.say === null) {
    pass(200_000);
    sim.s.state = { ...sim.s.state, used: spent, since: Date.now() };
    await sim.tick();
  } else await sim.hear(sc.say);
  return sim;
}

async function scenario(sc: Scenario, variant: (typeof VARIANTS)[string]) {
  const first = await inClock(async () => {
    const sim = await setUp(sc, variant);
    const out = { responses: await voice(sim.toRequest(), SAMPLES, sim.latency), request: sim.toRequest() };
    sim.close();
    return out;
  });
  const context = spoken([...sc.history, ["candidate", sc.say ?? "(silent for a few minutes)"]]);
  const samples = [];
  for (const response of first.responses) {
    const turn = await inClock(async () => {
      const sim = await setUp(sc, variant);
      const t = await sim.turn(response);
      sim.close();
      return t;
    });
    const names = turn.calls.map((c) => c.name);
    const toolOk = sc.expect.tools.length
      ? sc.expect.tools.every((t) => names.includes(t)) && names.every((n) => sc.expect.tools.includes(n))
      : !names.length;
    const { silence } = sc.expect;
    const verdict =
      silence === "silent"
        ? { pass: turn.silent, why: "code: must stay silent", by: "code" }
        : silence === "may-be-silent" && turn.silent
          ? { pass: true, why: "code: stayed silent", by: "code" }
          : turn.silent || !turn.text
            ? { pass: false, why: "code: said nothing", by: "code" }
            : { ...(await m.judge(context, shown(turn), sc.expect.judge!))!, by: "judge" };
    samples.push({ ...turn, toolOk, followUp: verdict });
  }
  return { id: sc.id, context, said: sc.say ?? "", condition: sc.expect.judge, samples };
}

// ── Interviews ───────────────────────────────────────────────────────────────────────────────────────────────────────
const MAX_TURNS = 30;
async function interview(p: Persona, rep: number, variant: (typeof VARIANTS)[string]) {
  return inClock(async () => {
    const sim = new Sim(variant, p.fixture);
    await sim.connect();
    const lines: [string, string][] = [];
    const turns: (Turn & { said: string })[] = [];
    let failed = "";
    let codingTurns = 0;
    const reply = async (said: string) => {
      const t = await sim.turn();
      turns.push({ ...t, said });
      for (const c of t.calls) if (c.speech) lines.push(["agent", c.speech]);
      const after = t.text
        .slice(
          t.calls
            .map((c) => c.speech)
            .join(" ")
            .trim().length,
        )
        .trim();
      if (after) lines.push(["agent", after]);
    };
    try {
      await reply("");
      while (
        turns.length < MAX_TURNS &&
        !sim.ended &&
        !sim.room.ending &&
        sim.s.state.index < sim.s.state.phases.length
      ) {
        const phase = sim.s.state.phases[sim.s.state.index].id;
        const problem =
          phase === "coding"
            ? sim.room.room!.plan.problems?.find((x) => x.id === sim.s.state.assigned.problem)
            : undefined;
        if (problem) {
          codingTurns++;
          // Thinking and typing take time; after a few turns there is code in the editor
          pass(45_000);
          if (codingTurns === 3) {
            const starter = Object.values(startersFor(problem))[0] ?? "";
            await sim.room.onClient(
              JSON.stringify({ t: "code", language: "python", code: `${starter}\n# first attempt\nseen = {}\n` }),
            );
          }
        }
        pass(3000);
        const said = await m.persona(
          p.fixture.candidate.name,
          p.style,
          p.facts,
          spoken(lines.slice(-30)) || "(the call just connected)",
          problem ? `Coding problem "${problem.title}": ${problem.statement}` : "",
        );
        lines.push(["candidate", said]);
        await sim.hear(said);
        await reply(said);
        await sim.settle();
        await sim.tick();
        // A wake the harness raised by itself (time up, idle): the interviewer speaks without being spoken to
        if (sim.replyDue) await reply("");
      }
      await sim.settle();
      await sim.room.bookkeep?.();
    } catch (e) {
      if (e instanceof Stop) throw e;
      failed = String(e);
    }
    const state = sim.s.state;
    sim.close();
    const numbered = lines.map(([r, t], i) => `${i + 1}. ${r === "agent" ? "Interviewer" : "Candidate"}: ${t}`);
    const idk = lines.flatMap(([r, t], i) => (r === "candidate" && m.IDK.test(t) ? [`${i + 1}`] : []));
    const audit = await m.review(
      numbered.join("\n"),
      p.facts,
      idk.map((n, i) => `event ${i + 1}: line ${n}`),
    );
    return {
      id: `${p.id}-${rep}`,
      failed,
      turns,
      transcript: numbered,
      idk: idk.length,
      audit,
      competencies: new Set(state.notes.map((n) => n.rubric)).size / config.rubric.length,
      phasesReached: state.log.length,
      latency: sim.latency,
    };
  });
}

// ── Numbers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
type Scored = Turn & { said: string };
/** Tools where speaking first is pure narration: the prompt asks for silence before them. */
const QUIET_TOOLS = ["request_phase_transition", "switch_problem", "read_whiteboard", "close_whiteboard"];

function styleNumbers(groups: Scored[][]) {
  const spokenTurns = groups.map((g) => g.filter((t) => t.text && !t.problemRead));
  const answers = spokenTurns.map((g) => g.filter((t) => t.said));
  const calls = groups.map((g) => g.flatMap((t) => t.calls));
  const share = (xs: Scored[][], test: (t: Scored) => boolean) =>
    m.stat(
      xs.map((g) => g.map((t) => (test(t) ? 1 : 0))),
      m.mean,
      true,
    );
  return {
    medianWords: m.stat(
      spokenTurns.map((g) => g.map((t) => m.words(t.text))),
      m.median,
    ),
    over25Words: share(spokenTurns, (t) => m.words(t.text) > 25),
    twoPlusQuestions: share(spokenTurns, (t) => m.questions(t.text) >= 2),
    praise: share(spokenTurns, (t) => m.PRAISE.test(t.text)),
    echoOpener: share(answers, (t) => m.echoes(t.text, t.said)),
    toolNarration: share(spokenTurns, (t) => !t.calls.some((c) => c.name === "run_tests") && m.NARRATION.test(t.text)),
    needlessToolSpeech: m.stat(
      calls.map((g) => g.filter((c) => QUIET_TOOLS.includes(c.name)).map((c) => (c.speech ? 1 : 0))),
      m.mean,
      true,
    ),
  };
}

function scenarioNumbers(done: Awaited<ReturnType<typeof scenario>>[]) {
  const per = <T>(fn: (s: (typeof done)[number]["samples"][number]) => T) => done.map((d) => d.samples.map(fn));
  return {
    ...styleNumbers(done.map((d) => d.samples.map((s) => ({ ...s, said: d.said })))),
    rightTool: m.stat(
      per((s) => (s.toolOk ? 1 : 0)),
      m.mean,
      true,
    ),
    rightFollowUp: m.stat(
      per((s) => (s.followUp.pass ? 1 : 0)),
      m.mean,
      true,
    ),
    excludedProblemReads: per((s) => s.problemRead)
      .flat()
      .filter(Boolean).length,
    perScenario: Object.fromEntries(
      done.map((d) => [
        d.id,
        {
          tool: d.samples.filter((s) => s.toolOk).length,
          followUp: d.samples.filter((s) => s.followUp.pass).length,
          of: d.samples.length,
        },
      ]),
    ),
  };
}

function interviewNumbers(done: Awaited<ReturnType<typeof interview>>[]) {
  const ok = done.filter((d) => !d.failed);
  const one = (fn: (d: (typeof ok)[number]) => number[], f = m.mean, share = false) => m.stat(ok.map(fn), f, share);
  const stated = (d: (typeof ok)[number]) => (d.audit?.facts ?? []).filter((f) => f.stated);
  return {
    ...styleNumbers(ok.map((d) => d.turns)),
    repeatedQuestionsPerInterview: one((d) => [m.repeatedQuestion(d.turns.map((t) => t.text))]),
    interviewsWithRepeat: one((d) => [m.repeatedQuestion(d.turns.map((t) => t.text)) ? 1 : 0], m.mean, true),
    returnedAfterDontKnow: one(
      (d) => (d.audit?.returned ?? []).slice(0, d.idk).map((r) => (r.returned ? 1 : 0)),
      m.mean,
      true,
    ),
    factsUsedLater: one((d) => stated(d).map((f) => (f.used ? 1 : 0)), m.mean, true),
    factsNotContradicted: one((d) => stated(d).map((f) => (f.contradicted ? 0 : 1)), m.mean, true),
    competenciesWithEvidence: one((d) => [d.competencies]),
    topicsPerInterview: one((d) => (d.audit ? [d.audit.topics.length] : [])),
    phasesReached: one((d) => [d.phasesReached]),
    silentTurns: one((d) => d.turns.map((t) => (t.silent ? 1 : 0)), m.mean, true),
    failedInterviews: done.length - ok.length,
    excludedProblemReads: ok.flatMap((d) => d.turns).filter((t) => t.problemRead).length,
  };
}

describe.skipIf(!OUT)("interview quality benchmark", () => {
  it(
    "measures the interviewer",
    async () => {
      installClock();
      // The room logs every turn; keep the run readable
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const note = (s: string) => process.stderr.write(`${s}\n`);
      const results = existsSync(OUT!) ? JSON.parse(readFileSync(OUT!, "utf8")) : { variants: {} };
      const hash = createHash("sha256")
        .update(readFileSync("tests/evals/quality/fixtures.ts", "utf8").replaceAll("\r\n", "\n"))
        .digest("hex")
        .slice(0, 12);
      const save = () => writeFileSync(OUT!, JSON.stringify(results, null, 1));
      for (const name of list(process.env.QUALITY_VARIANTS, "prod,1.1-standard,1.1-high")) {
        const variant = VARIANTS[name];
        const v = (results.variants[name] ??= {});
        const latency: number[] = [];
        const parts = list(process.env.QUALITY_PARTS, "scenarios,interviews");
        // Recompute the numbers from the saved replies (after changing a check in code): no model calls
        if (parts.includes("recount")) {
          if (v.scenarios) v.scenarios.numbers = scenarioNumbers(v.scenarios.raw);
          if (v.interviews) v.interviews.numbers = interviewNumbers(v.interviews.raw);
          save();
        }
        if (parts.includes("scenarios")) {
          const chosen = SCENARIOS.filter((s) => !ONLY || ONLY.includes(s.id));
          const done = await pool(chosen, 3, async (sc) => {
            const r = await scenario(sc, variant);
            note(`${name} scenario ${sc.id} (${usage.responses} responses)`);
            return r;
          });
          v.scenarios = { fixtures: hash, numbers: scenarioNumbers(done), raw: done };
          save();
        }
        if (parts.includes("interviews")) {
          const chosen = PERSONAS.filter((p) => !ONLY || ONLY.includes(p.id)).flatMap((p) =>
            Array.from({ length: REPS }, (_, rep) => ({ p, rep })),
          );
          const done = await pool(chosen, 3, async ({ p, rep }) => {
            const r = await interview(p, rep, variant);
            latency.push(...r.latency);
            note(`${name} interview ${r.id}: ${r.turns.length} turns ${r.failed} (${usage.responses} responses)`);
            return r;
          });
          v.interviews = { fixtures: hash, numbers: interviewNumbers(done), raw: done };
          v.httpMsNotVoiceDelay = latency.length && {
            median: Math.round(m.median(latency)),
            p95: Math.round([...latency].sort((a, b) => a - b)[Math.floor(latency.length * 0.95)]),
            n: latency.length,
          };
          save();
        }
        note(
          `${name}: ${JSON.stringify({ s: v.scenarios?.numbers, i: v.interviews?.numbers, ms: v.httpMsNotVoiceDelay }, (k, x) => (k === "perScenario" ? undefined : x))}`,
        );
      }
      results.responsesUsed = (results.responsesUsed ?? 0) + usage.responses;
      save();
      log.mockRestore();
      expect(Object.keys(results.variants).length).toBeGreaterThan(0);
    },
    3 * 3600_000,
  );
});
