import { describe, expect, it } from "vitest";
import { boostedKeywords, MAX_KEYWORDS } from "./keywords";

const base = { problem: [], identifiers: [], company: "Acme", projects: [], tech: [], prose: [], skills: [] };

describe("boostedKeywords", () => {
  it("puts their projects and technologies ahead of a long list of generic skills", () => {
    const out = boostedKeywords({
      ...base,
      projects: ["OrderRelay: event delivery", "x".repeat(80)],
      tech: ["NATS JetStream"],
      prose: ["Moved retries to a DLQ with NoSQL storage and gRPC."],
      skills: ["Python", "Git", ...Array.from({ length: 80 }, (_, i) => `Skill${i}`)],
    });
    expect(out).toHaveLength(MAX_KEYWORDS);
    expect(out.slice(0, 7)).toEqual(["Acme", "OrderRelay", "x".repeat(50), "NATS JetStream", "DLQ", "NoSQL", "gRPC"]);
    expect(out).toContain("idempotency");
    expect(out).toContain("exponential backoff");
    expect(out).not.toContain("Git");
  });

  it("dedupes ignoring case, keeps the first spelling and drops blanks", () => {
    const out = boostedKeywords({ ...base, tech: ["redis", "  "], skills: ["REDIS", "Python"], company: "" });
    expect(out.filter((k) => k.toLowerCase() === "redis")).toEqual(["redis"]);
    expect(out).toContain("Python"); // room left for the generic ones
    expect(out).not.toContain("");
  });
});
