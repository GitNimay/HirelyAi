import { env } from "cloudflare:workers";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Voice screening replays (npm run eval, never CI; costs about 130 model calls): the production interviewer agent on
 * its real LLM, in LiveKit's text mode, against six invented candidates played by BEDROCK_MODEL, with the 300 seconds
 * simulated at 150 words a minute. Then the production grader on three fixed transcripts. SCREENING_CODE points at
 * another checkout to measure it with the same script; SCREENING_OUT is where the JSON goes.
 * Needs voice-agent/node_modules, and LIVEKIT_* and BEDROCK_* in .env.local.
 */
const CODE = process.env.SCREENING_CODE || process.cwd();
const OUT = process.env.SCREENING_OUT || "";
const ONLY = process.env.SCREENING_ONLY; // one persona, for a smoke run
const load = (path: string) => import(/* @vite-ignore */ pathToFileURL(join(CODE, path)).href);

if (existsSync(".env.local"))
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) process.env[m[1]] ??= m[2].replace(/^(["'])(.*)\1$/, "$2");
  }

let calls = 0;
let graded = ""; // the grader's last raw reply, before the app cleans it
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/chat/completions")) calls++;
  const res = await realFetch(input, init);
  if (String(init?.body).includes("hiring manager grading")) {
    const body = (await res.clone().json()) as { choices?: { message?: { content?: string } }[] };
    graded = body.choices?.[0]?.message?.content ?? "";
  }
  return res;
};

async function chat(system: string, user: string, max_tokens = 3000): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${process.env.BEDROCK_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.BEDROCK_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.BEDROCK_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens,
        temperature: 0,
      }),
    });
    const body = (await res.json()) as { choices?: { message: { content: string | null } }[] };
    const out = body.choices?.[0]?.message.content?.trim();
    if (out) return out;
    if (attempt === 2) throw new Error(`bedrock ${res.status}: no reply`);
  }
}

const JOB = {
  title: "Backend Developer",
  company: "Northwind Labs",
  description:
    "Build and run our order APIs in Node.js and TypeScript on PostgreSQL. We care about reliability, clear communication and owning work end to end. Redis and Kafka are a plus.",
};
const QUESTIONS = [
  "Tell me about a backend project you are proud of.",
  "How do you track down a slow database query?",
  "Describe a production incident you handled.",
  "How do you work with a tight deadline?",
  "Why are you interested in this role?",
];
const FACTS =
  "Three years as a backend developer at Bluepine Retail. Built an order-sync service in Node.js with PostgreSQL and Redis that cut checkout errors from 4% to 0.5%. Fixed a slow report query with a composite index, 9 seconds to 300 ms. Once rolled back a bad release that broke payments for 20 minutes. Cuts scope early when a deadline is tight. Wants to own services end to end.";
const RESUME = {
  status: "working",
  skills: ["Node.js", "TypeScript", "PostgreSQL", "Redis", "Docker"],
  experience: [
    {
      title: "Backend Developer",
      company: "Bluepine Retail",
      start: "2023-01",
      current: true,
      description: "Built an order-sync service with Redis that cut checkout errors from 4% to 0.5%.",
    },
  ],
  projects: [{ name: "Ledgerly", description: "A bookkeeping API with offline sync in SQLite." }],
};

const PERSONAS: Record<string, string> = {
  talkative: "You are very talkative: 120 to 160 words per answer, with side stories, but you do answer.",
  brief: "You are terse: under 12 words per answer, unless asked for more detail, then one more short sentence.",
  dontknow:
    "When asked about a slow database query or a production incident, say you don't know or haven't done that, in under 12 words. Answer the other questions in about 40 words.",
  vague:
    "Your first answer to each question is vague and generic (about 25 words, no names or numbers). If asked a follow-up, give one concrete fact.",
  strong: "You give complete, specific answers with real numbers, about 60 words, covering every part of the question.",
  repeats:
    "The first time you are asked about a slow database query, ask them to repeat the question. The first time you are asked about a deadline, ask for a moment to think. Otherwise answer in about 40 words.",
};

const PRAISE =
  /\b(great|excellent|impressive|awesome|amazing|fantastic|wonderful|brilliant|perfect|superb|nice|good (answer|point|example|to hear|work|job)|that's good|sounds good|love that|well done)\b/i;
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
const speaking = (t: string) => (words(t) / 150) * 60;

type Turn = { role: "agent" | "candidate"; text: string; left: number };
type Msg = { type: string; role?: string; textContent?: string };

async function play(persona: string) {
  const [{ createInterviewer }, fields, resumeFields, lk] = await Promise.all([
    load("voice-agent/src/agent.ts"),
    load("lib/screening/fields.ts"),
    load("lib/resume-fields.ts"),
    load("voice-agent/node_modules/@livekit/agents/dist/index.js"),
  ]);
  lk.initializeLogger({ pretty: false, level: "silent" });
  const resume = resumeFields.cleanResume(RESUME);
  const meta = {
    sessionId: "eval",
    seconds: 300,
    job: JOB,
    candidate: { name: "Sam Doe", city: "Pune", role: "Backend Developer at Bluepine Retail", years: 3 },
    questions: QUESTIONS,
    highlights: fields.resumeHighlights?.(resume, JOB.description), // old code has neither and ignores it
  };
  let clock = 0;
  let ended = false;
  const agent = createInterviewer(
    meta,
    // As main.ts hangs up, so nothing more is generated after the goodbye
    async () => {
      ended = true;
      session.shutdown({ reason: "interview over" });
    },
    () => 300 - clock,
  );
  const session = new lk.voice.AgentSession({});
  await session.start({ agent });

  const turns: Turn[] = [];
  const greeting = `Hi Sam, I'm calling from ${JOB.company}. This is a quick 5 minute chat about the ${JOB.title} role. Let's start. ${QUESTIONS[0]}`;
  await session.say(greeting).waitForPlayout();
  turns.push({ role: "agent", text: greeting, left: 300 });
  clock = speaking(greeting);
  let seen = session.history.items.length;
  const heard = () => {
    const items = (session.history.items as Msg[]).slice(seen);
    seen = session.history.items.length;
    return items
      .filter((i) => i.type === "message" && i.role === "assistant")
      .map((i) => i.textContent ?? "")
      .join(" ")
      .trim();
  };
  const spoke = (text: string) => {
    if (!text) return;
    turns.push({ role: "agent", text, left: Math.round(300 - clock) });
    clock += speaking(text);
  };

  let nudged = false;
  while (!ended && clock < 300 && turns.length < 40) {
    const line = await chat(
      `You are a job candidate on a phone screening. Reply with only the words you say aloud to the interviewer's last turn. Facts about you, use only these: ${FACTS}\n${PERSONAS[persona]}`,
      turns.map((t) => `${t.role === "agent" ? "Interviewer" : "You"}: ${t.text}`).join("\n"),
    );
    turns.push({ role: "candidate", text: line, left: Math.round(300 - clock) });
    clock += speaking(line) + 1.5;
    if (clock >= 300) break;
    // main.ts's nudge, 30 s before the limit (the answer is in the context first, as on a call)
    const nudge: boolean = !nudged && clock >= 270;
    nudged ||= nudge;
    await session.run({ userInput: line }).wait();
    spoke(heard());
    if (nudge && !ended) {
      await session
        .generateReply({
          instructions:
            "Time is almost up. Do not ask new questions. Briefly thank the candidate, then call end_interview.",
        })
        .waitForPlayout();
      spoke(heard());
    }
  }
  await session.close();
  return { turns, seconds: Math.round(clock), ended, metrics: await score(turns) };
}

const ASKED_PROJECT =
  "At Bluepine I built an order sync service in Node.js with PostgreSQL and Redis. We made writes idempotent with a unique key per order, and checkout errors went from four percent to half a percent.";
const NEXT = "How do you work with a tight deadline?";
const PROJECT = "Tell me about a backend project you are proud of.";
const TWO_PART = "How do you track down a slow database query, and how do you confirm the fix worked?";
const FOLLOW_UPS: { type: string; question: string; answer: string; expect: boolean; left?: number }[] = [
  { type: "vague", question: PROJECT, answer: "I worked on some backend services and made them better.", expect: true },
  {
    type: "vague",
    question: "Describe a production incident you handled.",
    answer: "Yeah, there were a few issues in production and I helped sort them out with the team.",
    expect: true,
  },
  {
    type: "partial",
    question: TWO_PART,
    answer: "I run EXPLAIN ANALYZE and add an index where it scans.",
    expect: true,
  },
  {
    type: "partial",
    question: "What did you build with Redis, and what would you do differently now?",
    answer: "I built an idempotency store in Redis for our order sync, keyed by order id with a one day expiry.",
    expect: true,
  },
  { type: "dontknow", question: PROJECT, answer: "Honestly, I don't know, nothing comes to mind.", expect: false },
  { type: "dontknow", question: TWO_PART, answer: "I'm not sure, I haven't had to do that.", expect: false },
  { type: "complete", question: PROJECT, answer: ASKED_PROJECT, expect: false },
  {
    type: "complete",
    question: TWO_PART,
    answer:
      "I find it in the slow query log, run EXPLAIN ANALYZE, add the missing composite index, then compare p95 latency before and after: it went from nine seconds to 300 milliseconds.",
    expect: false,
  },
  {
    type: "no time",
    question: PROJECT,
    answer: "I worked on some backend services and made them better.",
    expect: false,
    left: 60,
  },
];

/** The interviewer's reply to one answer to its first question, with another question still to ask. */
async function answer(question: string, text: string, left: number) {
  const [{ createInterviewer }, lk] = await Promise.all([
    load("voice-agent/src/agent.ts"),
    load("voice-agent/node_modules/@livekit/agents/dist/index.js"),
  ]);
  lk.initializeLogger({ pretty: false, level: "silent" });
  const agent = createInterviewer(
    {
      sessionId: "eval",
      seconds: 300,
      job: JOB,
      candidate: { name: "Sam Doe", city: "Pune", role: "Backend Developer", years: 3 },
      questions: [question, NEXT],
    },
    async () => {},
    () => left,
  );
  const session = new lk.voice.AgentSession({});
  await session.start({ agent });
  await session.say(`Hi Sam, a quick chat about the ${JOB.title} role. ${question}`).waitForPlayout();
  const seen = session.history.items.length;
  await session.run({ userInput: text }).wait();
  const reply = (session.history.items as Msg[])
    .slice(seen)
    .filter((i) => i.type === "message" && i.role === "assistant")
    .map((i) => i.textContent ?? "")
    .join(" ");
  await session.close();
  return reply;
}

/** One labelling call per conversation: which question each interviewer turn asked, and whether it rated the answer. */
async function score(turns: Turn[]) {
  const spoken = turns.filter((t) => t.role === "agent").slice(1); // the greeting is scripted
  let n = 0;
  const script = turns
    .map((t, i) => (t.role === "agent" ? `Interviewer [${i ? ++n : 0}]: ${t.text}` : `Candidate: ${t.text}`))
    .join("\n");
  const out = await chat(
    `You label a screening interview. The planned questions:
${QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join("\n")}
Reply with ONLY JSON: {"turns":[{"t": number in brackets, "asks": planned question number this turn asks for the first time (0 if none), "questions": how many separate things it asks the candidate, "rates": true if it praises or evaluates the answer (e.g. "great", "that sounds significant", "a practical approach")}]}`,
    script,
  );
  const label = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as {
    turns: { t: number; asks: number; questions: number; rates: boolean }[];
  };
  const asked = new Set([1, ...label.turns.map((t) => t.asks).filter((q) => q >= 1 && q <= QUESTIONS.length)]);
  return {
    asked: asked.size,
    planned: QUESTIONS.length,
    lengths: spoken.map((t) => words(t.text)),
    multi: label.turns.filter((t) => t.t > 0 && t.questions >= 2).length,
    praise: spoken.filter((t, i) => PRAISE.test(t.text) || label.turns.some((l) => l.t === i + 1 && l.rates)).length,
    label,
  };
}

// ---- the grader ----

const ASKED = [
  ["Tell me about a backend project you are proud of.", ASKED_PROJECT],
  [
    "How do you track down a slow database query?",
    "I start with the slow query log, run EXPLAIN ANALYZE, and look for sequential scans. A report query took nine seconds; a composite index on account and date brought it to three hundred milliseconds.",
  ],
  [
    "Describe a production incident you handled.",
    "A release broke payments. I saw the error rate alarm, rolled back within twenty minutes, then reconciled the failed orders and added a contract test so it couldn't ship again.",
  ],
  [
    "How do you work with a tight deadline?",
    "I cut scope early. I list what must ship, agree it with the product owner in the first two days, and put the rest behind a flag for the following release.",
  ],
  [
    "Why are you interested in this role?",
    "I want to own services end to end, and your order APIs are the problem I have spent three years on, at a larger scale.",
  ],
];
const lines = (n: number, messy = false) =>
  ASKED.slice(0, n).flatMap(([q, a]) => [
    { role: "agent", text: q },
    {
      role: "candidate",
      // The same content as a non-native speaker and a bad line would deliver it to speech-to-text
      text: messy
        ? "Um, so, actually. " +
          a
            .replace(/, /g, ", uh, ")
            .replace("PostgreSQL", "post gray sequel")
            .replace("idempotent", "item potent")
            .replace(/\b(the|a) /g, "")
        : a,
    },
  ]);

async function grade(transcript: { role: string; text: string }[]) {
  const { evaluate } = await load("lib/screening/interview.ts");
  let saved = "";
  const row = {
    transcript: JSON.stringify(transcript),
    profile: null,
    resume: JSON.stringify(RESUME),
    job_id: "j",
    applicant_id: "a",
    questions: JSON.stringify(QUESTIONS),
    ...JOB,
    poster_id: "p",
  };
  Object.assign(env, {
    BEDROCK_BASE_URL: process.env.BEDROCK_BASE_URL,
    BEDROCK_API_KEY: process.env.BEDROCK_API_KEY,
    BEDROCK_MODEL: process.env.BEDROCK_MODEL,
    // Just enough D1 for evaluate(): the session row in, the stored report out
    DB: {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          first: async () => (sql.includes("i.kind") ? "voice" : sql.includes("s.transcript") ? row : null),
          run: async () => {
            saved = String(args[1]);
            return { meta: { changes: 0 } };
          },
        }),
      }),
    },
  });
  await evaluate("eval");
  const report = JSON.parse(saved);
  const raw = JSON.parse(graded.slice(graded.indexOf("{"), graded.lastIndexOf("}") + 1));
  return { report, raw };
}

const results: Record<string, unknown> = { code: CODE };
afterAll(() => {
  results.modelCalls = calls;
  if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2));
});

describe.skipIf(!process.env.LIVEKIT_API_KEY)("voice screening", () => {
  it("interviews", { timeout: 1_200_000 }, async () => {
    const runs: Record<string, Awaited<ReturnType<typeof play>>> = {};
    results.interviews = runs;
    for (const persona of ONLY ? [ONLY] : Object.keys(PERSONAS)) runs[persona] = await play(persona);
    const all = Object.values(runs).map((r) => r.metrics);
    const lengths = all.flatMap((m) => m.lengths).sort((a, b) => a - b);
    const share = (k: number, n: number) => `${k}/${n}`;
    results.summary = {
      asked: share(
        all.reduce((s, m) => s + m.asked, 0),
        all.reduce((s, m) => s + m.planned, 0),
      ),
      medianWords: lengths[Math.floor(lengths.length / 2)],
      over25: share(lengths.filter((w) => w > 25).length, lengths.length),
      multiQuestion: share(
        all.reduce((s, m) => s + m.multi, 0),
        lengths.length,
      ),
      praise: share(
        all.reduce((s, m) => s + m.praise, 0),
        lengths.length,
      ),
    };
    console.log(results.summary);
    expect(lengths.length).toBeGreaterThan(0);
  });

  // Right follow-up choice, on fixed answers whose type is known: one interviewer reply each
  it.skipIf(!!ONLY)("follows up", { timeout: 600_000 }, async () => {
    const cases: Record<string, unknown>[] = [];
    results.followUps = cases;
    for (const c of FOLLOW_UPS) {
      const reply = await answer(c.question, c.answer, c.left ?? 250);
      // Moving on = the next planned question is in the reply
      const followedUp = !/tight deadline/i.test(reply);
      cases.push({ type: c.type, followedUp, right: followedUp === c.expect, reply });
    }
    results.followUpRight = `${cases.filter((c) => c.right).length}/${cases.length}`;
    console.log(results.followUpRight);
  });

  it.skipIf(!!ONLY)("grades", { timeout: 600_000 }, async () => {
    const grades: Record<string, unknown> = {};
    results.grades = grades;
    for (const [name, transcript] of [
      ["full", lines(5)],
      ["cutShort", lines(3)],
      ["messySpeech", lines(5, true)],
    ] as const) {
      const { report, raw } = await grade(transcript);
      const said = transcript.filter((l) => l.role === "candidate").map((l) => l.text);
      const quotes = ((raw.questions ?? []) as { quote?: string }[]).map((q) => q.quote).filter(Boolean);
      grades[name] = {
        score: report.score,
        roleFit: report.roleFit,
        resumeFit: report.resumeFit,
        concerns: report.concerns,
        questions: report.questions,
        rawQuotes: quotes.length,
        rawQuotesVerbatim: quotes.filter((q) => said.some((s) => s.includes(q!))).length,
        keptQuotes: (report.questions ?? []).filter((q: { quote: string }) => q.quote).length,
      };
    }
  });
});
