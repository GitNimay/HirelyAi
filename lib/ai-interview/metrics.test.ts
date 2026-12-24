import { describe, expect, it } from "vitest";
import { newMetrics, observe, summarizeMetrics, type Seen } from "./metrics";

const none = { competencies: 0, rubric: 5, claims: 0 };

describe("interview metrics", () => {
  it("measures reply delay, talk share, interruptions, turns, tools and drops", () => {
    let m = newMetrics();
    const at = (now: number, type: string, e: Seen = {}) => observe(m, type, e, now);
    at(0, "user_started_speaking");
    at(3000, "user_finished_speaking");
    at(3900, "assistant_started_speaking");
    at(3900, "audio_chunk", { audio: "a" });
    at(3950, "audio_chunk", { audio: "a" });
    at(4900, "assistant_finished_speaking");
    at(4900, "utterance", { role: "agent", text: "Okay. How did you test it? And what broke?" });
    at(4900, "utterance", { role: "candidate", text: "ignored" });
    // It survives a restart as plain JSON
    m = JSON.parse(JSON.stringify(m));
    at(5000, "user_started_speaking");
    at(5500, "assistant_started_speaking"); // talks over them
    at(6000, "interrupted_response");
    at(7000, "user_finished_speaking");
    at(9000, "assistant_chose_not_to_respond");
    at(9500, "audio_chunk", { audio: "a" }); // not a reply to them any more
    at(9600, "tool_call", { tool_name: "run_tests" });
    at(9700, "tool_result", { tool_name: "run_tests", output: { error: "No problem assigned yet." } });
    at(9800, "tool_call_output_processed", { tool: { name: "run_tests" }, timed_out: true });
    at(9900, "tool_call_interrupted", { tool_name: "made up <name>" });
    at(9950, "topic", { label: "Redis cache" });
    at(9960, "topic", { label: "Redis cache" });
    at(9999, "voice_drop");
    at(9999, "something_new");

    expect(summarizeMetrics(m, { competencies: 2, rubric: 5, claims: 1 })).toEqual({
      replies: 1,
      reply_delay_median_ms: 900,
      reply_delay_p95_ms: 900,
      interrupted_by_candidate: 1,
      interrupted_by_interviewer: 1,
      turns: 1,
      turn_words_median: 9,
      turns_over_25_words_share: 0,
      turns_with_2_questions: 1,
      voice_drops: 1,
      candidate_drops: 0,
      interviewer_talk_share: 0.23,
      topics: 1,
      competencies_covered: 2,
      competencies_total: 5,
      claims_probed: 1,
      tool_run_tests_calls: 1,
      tool_run_tests_errors: 1,
      tool_run_tests_timeouts: 1,
      tool_run_tests_cancelled: 0,
      tool_other_calls: 0,
      tool_other_errors: 0,
      tool_other_timeouts: 0,
      tool_other_cancelled: 1,
    });
  });

  it("interpolates the percentiles and reports nothing as null", () => {
    const m = newMetrics();
    expect(summarizeMetrics(m, none)).toMatchObject({ reply_delay_median_ms: null, interviewer_talk_share: null });
    m.delays.push(400, 100, 300, 200);
    m.words.push(10, 40);
    expect(summarizeMetrics(m, none)).toMatchObject({
      reply_delay_median_ms: 250,
      reply_delay_p95_ms: 385,
      turn_words_median: 25,
      turns_over_25_words_share: 0.5,
    });
  });
});
