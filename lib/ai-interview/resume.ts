/** Picking an interview back up after a reload or a lost connection (the room and the candidate page). */
import type { Line } from "../screening/fields";

/**
 * The question still waiting for an answer, in the interviewer's own words: their last line, if nothing was said after
 * it and it asks something. A long line keeps only the sentences up to and including the question. Null otherwise.
 */
export function pendingQuestion(transcript: Line[]): string | null {
  const last = transcript.at(-1);
  if (last?.role !== "agent" || !last.text.includes("?")) return null;
  // Not the welcome or hello it opened with: they get a welcome back instead
  const text = last.text
    .replace(/^((welcome back|hi|hello|hey)( there)?[.!,]\s*)+/i, "")
    .replace(/^./, (c) => c.toUpperCase());
  if (text.length <= 300) return text;
  const sentences = text.match(/[^.?!]+[.?!]+/g) ?? [text];
  const at = sentences.findLastIndex((s) => s.includes("?"));
  return sentences
    .slice(Math.max(0, at - 1), at + 1)
    .join("")
    .trim()
    .slice(-600);
}

/** Retry delay after `tries` failed attempts: doubling from 0.5 s to `cap`, jittered so tabs don't retry in step. */
export const backoff = (tries: number, cap = 8000, random = Math.random()) =>
  Math.round(Math.min(cap, 500 * 2 ** tries) * (0.5 + random / 2));
