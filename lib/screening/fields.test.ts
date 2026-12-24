import { describe, expect, it } from "vitest";
import {
  callKeyterms,
  cleanAnswers,
  cleanMcq,
  cleanProfile,
  cleanQuestionResults,
  partialNote,
  cleanQuestions,
  cleanReport,
  cleanTranscript,
  gradeMcq,
  resumeHighlights,
  resumeYears,
  screeningFacts,
} from "./fields";
import { emptyExperience, emptyResume } from "../resume-fields";

describe("cleanQuestions", () => {
  it("takes one per line, drops blanks and keeps at most five", () => {
    expect(cleanQuestions(" a \n\n b\nc\nd\ne\nf")).toEqual(["a", "b", "c", "d", "e"]);
    expect(cleanQuestions(42)).toEqual([]);
  });
});

describe("cleanProfile", () => {
  it("reports missing fields and a bad phone, clamps years and drops unsafe links", () => {
    const p = cleanProfile({
      name: " Ada ",
      phone: "abc",
      city: "Pune",
      role: "",
      years: "120",
      notice: "toString",
      link: "javascript:alert(1)",
    });
    expect(p.profile).toMatchObject({ name: "Ada", years: 50, notice: "30d", link: "" });
    expect(p.missing).toEqual(["role", "phone"]);
  });
});

describe("cleanReport", () => {
  it("clamps the score, derives fit from it and drops junk list items", () => {
    const r = cleanReport({ score: 140, fit: "weak", summary: "ok", strengths: ["x", 3, ""] });
    expect(r).toMatchObject({ score: 100, fit: "strong", strengths: ["x"], concerns: [] });
    expect(cleanReport(null).summary).toBe("");
  });

  it.each([
    [75, "strong"],
    [74, "moderate"],
    [50, "moderate"],
    [49, "weak"],
  ])("labels a score of %i as %s, whatever the model said", (score, fit) => {
    expect(cleanReport({ score, fit: "strong" }).fit).toBe(fit);
  });

  it("leaves absent part scores undefined (old reports) and clamps present ones", () => {
    const old = cleanReport({ score: 60, fit: "moderate" });
    expect(old.resumeFit).toBeUndefined();
    expect(old.roleFit).toBeUndefined();
    expect(cleanReport({ resumeFit: null, roleFit: "n/a" }).roleFit).toBeUndefined();
    expect(cleanReport({ resumeFit: 140, roleFit: "70" })).toMatchObject({ resumeFit: 100, roleFit: 70 });
  });

  it("weights 35% resume and 65% interview, ignoring the model's own score", () => {
    expect(cleanReport({ score: 10, resumeFit: 80, roleFit: 60 })).toMatchObject({ score: 67, fit: "moderate" });
    expect(cleanReport({ score: 10, resumeFit: 100, roleFit: 80 }).fit).toBe("strong");
    expect(cleanReport({ score: 10, roleFit: 62 }).score).toBe(62);
  });

  it("caps the summary at 220 characters and three items of 80 each", () => {
    const capped = cleanReport({
      summary: "x".repeat(300),
      strengths: ["a", "b", "c", "d"],
      concerns: ["y".repeat(100)],
    });
    expect(capped.summary).toHaveLength(220);
    expect(capped.strengths).toHaveLength(3);
    expect(capped.concerns[0]).toHaveLength(80);
  });
});

describe("cleanTranscript", () => {
  it("drops empty lines and treats unknown roles as the candidate", () => {
    expect(cleanTranscript([{ role: "agent", text: "Hi" }, { role: "x", text: " yo " }, { text: "" }, null])).toEqual([
      { role: "agent", text: "Hi" },
      { role: "candidate", text: "yo" },
    ]);
  });

  it("joins one answer split by a pause into one line", () => {
    expect(
      cleanTranscript([
        { role: "agent", text: "Q1?" },
        { role: "candidate", text: "First," },
        { role: "candidate", text: "then more." },
        { role: "agent", text: "Q2?" },
      ]),
    ).toEqual([
      { role: "agent", text: "Q1?" },
      { role: "candidate", text: "First, then more." },
      { role: "agent", text: "Q2?" },
    ]);
  });
});

describe("callKeyterms", () => {
  it("collects resume skills, companies, titles and tech terms from the job, without duplicates", () => {
    const kt = callKeyterms("We use Node.js, C++ and AWS with PostgreSQL. The team ships daily.", {
      skills: ["React", "react", "TypeScript"],
      experience: [{ title: "SDE 2", company: "Acme" }],
    });
    expect(kt).toEqual(["Acme", "Node.js", "C++", "AWS", "PostgreSQL", "React", "TypeScript", "SDE 2"]);
  });

  it("puts project names and the technologies written in descriptions first", () => {
    const kt = callKeyterms("We use AWS.", {
      skills: ["React"],
      experience: [{ title: "SDE", company: "Acme", description: "Moved billing to Kafka and gRPC." }],
      projects: [{ name: "Ledgerly", description: "Offline sync with SQLite" }],
    });
    expect(kt).toEqual(["Ledgerly", "Acme", "gRPC", "SQLite", "Kafka", "AWS", "React", "SDE"]);
  });

  it("handles no resume and caps the list at 80", () => {
    expect(callKeyterms("x", null)).toEqual([]);
    expect(
      callKeyterms("", { skills: Array.from({ length: 120 }, (_, i) => `skill${i}`), experience: [] }),
    ).toHaveLength(80);
  });
});

describe("resumeYears", () => {
  it("counts from the earliest start and ignores blanks", () => {
    expect(resumeYears([{ start: "2021-03" }, { start: "2019-10" }, { start: "" }], new Date(2026, 9, 10))).toBe(7);
    expect(resumeYears([], new Date())).toBe(0);
  });
});

describe("MCQ tests", () => {
  const m = cleanMcq([
    { q: " What is 2+2? ", options: ["3", "", "4"], answer: 2 },
    { q: "No answer", options: ["a", "b"], answer: 5 },
    { q: "Dupes", options: ["a", "a"], answer: 0 },
    null,
  ]);

  it("drops blank options with the answer following its text, and skips broken questions", () => {
    expect(m).toEqual([{ q: "What is 2+2?", options: ["3", "4"], answer: 1 }]);
  });

  it("reports broken questions in strict mode", () => {
    expect(() => cleanMcq([{ q: "x", options: ["a"], answer: 0 }], true)).toThrow(
      /Question 1 needs at least 2 options/,
    );
  });

  it("turns out-of-range answers into unanswered", () => {
    expect(cleanAnswers([1, 9, "x"], [{ options: ["a", "b"] }, { options: ["a", "b"] }, { options: ["a"] }])).toEqual([
      1, -1, -1,
    ]);
  });

  it("grades right, wrong and unanswered", () => {
    const g = gradeMcq(
      [
        ...m,
        { q: "y", options: ["a", "b"], answer: 0 },
        { q: "z", options: ["a", "b"], answer: 1 },
        { q: "w", options: ["a", "b"], answer: 1 },
      ],
      [1, 0, -1, 0],
    );
    expect(g).toMatchObject({ score: 50, fit: "moderate", summary: "2 of 4 correct, 1 unanswered." });
    expect(screeningFacts("mcq", 10)).toBe("10 questions · 10 min");
  });
});

describe("resumeHighlights", () => {
  const job = (title: string, description: string, current = false) => ({
    ...emptyExperience(),
    title,
    company: "Acme",
    description,
    current,
  });

  it("keeps the latest and most relevant roles, job skills first, and no contact details", () => {
    const text = resumeHighlights(
      {
        ...emptyResume(),
        name: "Asha Rao",
        email: "asha@example.com",
        experience: [
          job("Analyst", "Built reports. Mail me at asha@example.com or +91 98765 43210."),
          job("Lead", "Ran the team.", true),
          job("Engineer", "Wrote Go services. Cut latency by 40% on the Go API."),
        ],
        projects: [{ name: "Ledgerly", link: "https://ledgerly.dev", description: "See www.ledgerly.dev/demo" }],
        skills: ["Excel", "Go"],
      },
      "Go developer",
    );
    expect(text.split("\n")).toEqual([
      "Role: Lead at Acme (current). Ran the team.",
      "Role: Engineer at Acme. Cut latency by 40% on the Go API.",
      "Project: Ledgerly. See",
      "Skills: Go, Excel",
    ]);
    expect(text).not.toMatch(/Asha|@|98765|http/);
  });

  it("stays under 900 characters and is empty for an empty resume", () => {
    const long = job("x".repeat(100), "y".repeat(2000), true);
    const projects = Array.from({ length: 5 }, () => ({
      name: "p".repeat(100),
      link: "",
      description: "z".repeat(999),
    }));
    expect(resumeHighlights({ ...emptyResume(), experience: [long, long], projects }, "").length).toBeLessThanOrEqual(
      900,
    );
    expect(resumeHighlights(emptyResume(), "Go")).toBe("");
  });
});

describe("cleanQuestionResults", () => {
  const said = ["Um, I moved the queue to Kafka, and p99 fell by half."];
  const raw = [
    {
      n: 1,
      asked: true,
      answered: true,
      score: 9,
      quote: "I moved the queue to Kafka and p99 fell",
      reason: "specific",
    },
    { n: 2, asked: false, answered: true, score: 1, quote: "p99 fell by half", reason: "not reached" },
    { n: 3, asked: true, answered: true, score: 3, quote: "I led a team of ten", reason: "made up" },
  ];

  it("keeps real quotes, drops invented ones and never scores a question that wasn't asked", () => {
    const out = cleanQuestionResults(raw, ["a", "b", "c", "d"], said)!;
    expect(out.map((q) => [q.question, q.asked, q.score, q.quote])).toEqual([
      ["a", true, 5, "I moved the queue to Kafka and p99 fell"],
      ["b", false, null, ""],
      ["c", true, 3, ""],
      ["d", false, null, ""],
    ]);
    expect(out[1].answered).toBe(false);
    expect(partialNote(out)).toBe("Only 2 of 4 questions were asked");
    expect(partialNote(out.filter((q) => q.asked))).toBe("");
  });

  it("keeps a long real quote whole", () => {
    const long = "we shipped it ".repeat(30).trim();
    expect(cleanQuestionResults([{ n: 1, asked: true, quote: long }], ["a"], [long])![0].quote).toBe(long);
  });

  it("is absent when the grader returned none", () => {
    expect(cleanQuestionResults(undefined, ["a"], said)).toBeUndefined();
    expect(cleanQuestionResults([], ["a"], said)).toBeUndefined();
  });
});
