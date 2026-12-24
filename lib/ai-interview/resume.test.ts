import { describe, expect, it } from "vitest";
import { backoff, pendingQuestion } from "./resume";

const agent = (text: string) => ({ role: "agent" as const, text });

describe("pendingQuestion", () => {
  it("is the interviewer's last question, only while nothing has been said after it", () => {
    expect(pendingQuestion([agent("How did you shard it?")])).toBe("How did you shard it?");
    expect(pendingQuestion([agent("How did you shard it?"), { role: "candidate", text: "By user id" }])).toBeNull();
    expect(pendingQuestion([agent("Take your time.")])).toBeNull();
    expect(pendingQuestion([])).toBeNull();
  });

  it("doesn't stack welcomes across several rejoins", () => {
    expect(pendingQuestion([agent("Welcome back. Welcome back! Why Redis?")])).toBe("Why Redis?");
  });

  it("leaves out the hello it opened with", () => {
    expect(pendingQuestion([agent("Hi, is this Asha?")])).toBe("Is this Asha?");
    expect(pendingQuestion([agent("Hiring aside, why Go?")])).toBe("Hiring aside, why Go?");
  });

  it("cuts a long turn down to the question and the sentence before it", () => {
    const long = `${"We talked about many things here. ".repeat(12)}Suppose traffic doubles. What breaks first? Take your time.`;
    expect(pendingQuestion([agent(long)])).toBe("Suppose traffic doubles. What breaks first?");
  });
});

describe("backoff", () => {
  it("doubles with jitter and stops at the cap", () => {
    expect([0, 1, 2].map((n) => backoff(n, 8000, 1))).toEqual([500, 1000, 2000]);
    expect(backoff(0, 8000, 0)).toBe(250);
    expect(backoff(20, 8000, 1)).toBe(8000);
  });
});
