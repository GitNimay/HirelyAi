/**
 * Per-interview conversation metrics, so interview quality can be watched in production. The room feeds it the Phonic
 * events it receives (plus a few of its own); it keeps numbers only, never transcript text. Pure: no I/O, no clock.
 * Plain JSON, so it lives in the room's saved state and survives a restart. Never shown to candidates.
 */
import { TOOLS } from "./harness";

type ToolCount = { calls: number; errors: number; timeouts: number; cancelled: number };
export type Metrics = {
  /** ms from the candidate stopping to the interviewer's first audio, one per reply. */
  delays: number[];
  /** Words in each interviewer turn. */
  words: number[];
  multiQuestion: number;
  /** byCandidate: they cut the interviewer off; byInterviewer: it started talking while they still were. */
  interruptions: { byCandidate: number; byInterviewer: number };
  tools: Record<string, ToolCount>;
  drops: { voice: number; candidate: number };
  spoke: { agent: number; candidate: number }; // ms
  topics: string[]; // the bookkeeper's labels, only to count distinct ones
  agentSince: number | null;
  candidateSince: number | null;
  waitingSince: number | null; // the candidate finished and no reply audio has arrived yet
};

export const newMetrics = (): Metrics => ({
  delays: [],
  words: [],
  multiQuestion: 0,
  interruptions: { byCandidate: 0, byInterviewer: 0 },
  tools: {},
  drops: { voice: 0, candidate: 0 },
  spoke: { agent: 0, candidate: 0 },
  topics: [],
  agentSince: null,
  candidateSince: null,
  waitingSince: null,
});

const MAX = 500; // turns kept; far more than an hour of interview has
const MAX_DELAY_MS = 60_000; // anything longer isn't a reply to what they said

export type Seen = {
  text?: unknown;
  role?: unknown;
  label?: unknown;
  audio?: unknown;
  tool_name?: unknown;
  tool?: { name?: unknown };
  timed_out?: unknown;
  error_message?: unknown;
  output?: unknown;
};

/** A tool's counters. Names the model made up are lumped together, so no free text can get in. */
const count = (m: Metrics, name: unknown) => {
  const key = typeof name === "string" && Object.hasOwn(TOOLS, name) ? name : "other";
  return (m.tools[key] ??= { calls: 0, errors: 0, timeouts: 0, cancelled: 0 });
};

const stopped = (m: Metrics, who: "agent" | "candidate", now: number) => {
  const since = who === "agent" ? m.agentSince : m.candidateSince;
  if (since !== null) m.spoke[who] += Math.max(0, now - since);
  if (who === "agent") m.agentSince = null;
  else m.candidateSince = null;
};

/** One event, added to the counters. Unknown types are ignored. */
export function observe(m: Metrics, type: string, e: Seen, now: number) {
  switch (type) {
    case "user_started_speaking":
      m.candidateSince = now;
      m.waitingSince = null;
      return;
    case "user_finished_speaking":
      stopped(m, "candidate", now);
      m.waitingSince = now;
      return;
    case "input_cancelled": // noise, not speech
      m.candidateSince = null;
      return;
    case "assistant_started_speaking":
      if (m.candidateSince !== null) m.interruptions.byInterviewer++;
      m.agentSince = now;
      return;
    case "audio_chunk":
      if (m.waitingSince === null || !e.audio) return;
      if (now - m.waitingSince <= MAX_DELAY_MS && m.delays.length < MAX) m.delays.push(now - m.waitingSince);
      m.waitingSince = null;
      return;
    case "assistant_finished_speaking":
      return stopped(m, "agent", now);
    case "interrupted_response":
      m.interruptions.byCandidate++;
      return stopped(m, "agent", now);
    case "assistant_chose_not_to_respond":
      m.waitingSince = null;
      return;
    case "utterance": {
      if (e.role !== "agent" || typeof e.text !== "string" || !e.text.trim() || m.words.length >= MAX) return;
      m.words.push(e.text.trim().split(/\s+/).length);
      if ((e.text.match(/\?/g) ?? []).length >= 2) m.multiQuestion++;
      return;
    }
    case "tool_call":
      count(m, e.tool_name).calls++;
      return;
    case "tool_result": // the harness's own answer: a rejected or failed call carries `error`
      if (e.output && typeof e.output === "object" && "error" in e.output) count(m, e.tool_name).errors++;
      return;
    case "tool_call_output_processed": // Phonic's view: did our output make it in time
      if (e.timed_out) count(m, e.tool?.name).timeouts++;
      else if (e.error_message) count(m, e.tool?.name).errors++;
      return;
    case "tool_call_interrupted":
      count(m, e.tool_name).cancelled++;
      return;
    case "voice_drop":
    case "disconnect":
      m.drops[type === "voice_drop" ? "voice" : "candidate"]++;
      stopped(m, "agent", now);
      stopped(m, "candidate", now);
      m.waitingSince = null;
      return;
    case "topic":
      if (typeof e.label === "string" && !m.topics.includes(e.label) && m.topics.length < 100) m.topics.push(e.label);
      return;
  }
}

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const at = (s.length - 1) * q;
  const lo = Math.floor(at);
  return Math.round(s[lo] + (s[Math.ceil(at)] - s[lo]) * (at - lo));
};
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) / 100 : null);

/** The finished numbers: flat, numbers (or null) only, ready for one analytics event and the saved state. */
export function summarizeMetrics(m: Metrics, covered: { competencies: number; rubric: number; claims: number }) {
  return {
    replies: m.delays.length,
    reply_delay_median_ms: quantile(m.delays, 0.5),
    reply_delay_p95_ms: quantile(m.delays, 0.95),
    interrupted_by_candidate: m.interruptions.byCandidate,
    interrupted_by_interviewer: m.interruptions.byInterviewer,
    turns: m.words.length,
    turn_words_median: quantile(m.words, 0.5),
    turns_over_25_words_share: share(m.words.filter((w) => w > 25).length, m.words.length),
    turns_with_2_questions: m.multiQuestion,
    voice_drops: m.drops.voice,
    candidate_drops: m.drops.candidate,
    interviewer_talk_share: share(m.spoke.agent, m.spoke.agent + m.spoke.candidate),
    topics: m.topics.length,
    competencies_covered: covered.competencies,
    competencies_total: covered.rubric,
    claims_probed: covered.claims,
    ...Object.fromEntries(
      Object.entries(m.tools).flatMap(([name, c]) => Object.entries(c).map(([k, v]) => [`tool_${name}_${k}`, v])),
    ),
  } as Record<string, number | null>;
}
