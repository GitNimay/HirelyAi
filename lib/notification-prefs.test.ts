import { describe, expect, it } from "vitest";
import { TYPES } from "./notification-format";
import {
  cleanPrefs,
  defaultPrefs,
  emailModeSql,
  emailsInstantly,
  GROUPS,
  groupOf,
  inDigest,
  INSTANT,
  parsePrefs,
  serializePrefs,
} from "./notification-prefs";

describe("groups", () => {
  it("files every notification type under exactly one group", () => {
    const filed = GROUPS.flatMap((g) => g.types);
    expect(filed.sort()).toEqual([...TYPES].sort());
  });

  it("only offers instant emails for groups that have a type worth one", () => {
    for (const g of GROUPS.filter((x) => x.email === "instant")) expect(g.types.some((t) => INSTANT[t])).toBe(true);
  });

  it("never emails suggestions", () => {
    expect(groupOf("suggestion")).toMatchObject({ inAppOnly: true, email: "off" });
    expect(INSTANT.suggestion).toBeUndefined();
  });
});

describe("parsePrefs / serializePrefs", () => {
  it("reads nothing, garbage or the wrong shape as the defaults", () => {
    for (const raw of [null, "", "{", "[]", '"x"', '{"g":5,"digest":"hourly"}'])
      expect(parsePrefs(raw)).toEqual(defaultPrefs());
  });

  it("stores only what differs from the defaults", () => {
    expect(serializePrefs(defaultPrefs())).toBeNull();
    const p = defaultPrefs();
    p.groups.reactions.app = false;
    p.groups.mentions.email = "digest";
    p.digest = "weekly";
    p.paused = true;
    const json = serializePrefs(p);
    expect(JSON.parse(json!)).toEqual({
      g: { reactions: { app: 0 }, mentions: { email: "digest" } },
      digest: "weekly",
      paused: 1,
    });
    expect(parsePrefs(json)).toEqual(p);
  });

  it("ignores an email mode stored for an in-app-only group", () => {
    expect(parsePrefs('{"g":{"suggestions":{"email":"instant"}}}').groups.suggestions.email).toBe("off");
  });
});

describe("cleanPrefs", () => {
  it("keeps valid choices and drops invented ones", () => {
    const p = cleanPrefs({
      groups: { comments: { app: true, email: "instant" }, followers: { app: false, email: "loud" }, hacker: {} },
      digest: "weekly",
      paused: "yes",
    });
    expect(p.groups.comments).toEqual({ app: true, email: "instant" });
    expect(p.groups.followers).toEqual({ app: false, email: "digest" });
    expect(p.digest).toBe("weekly");
    expect(p.paused).toBe(false);
    expect(p).not.toHaveProperty("groups.hacker");
  });

  it("survives junk input", () => {
    expect(cleanPrefs(null)).toEqual(defaultPrefs());
    expect(cleanPrefs("x")).toEqual(defaultPrefs());
  });
});

describe("emailsInstantly / inDigest", () => {
  it("emails decisions and invitations right away by default, never likes", () => {
    const p = defaultPrefs();
    expect(emailsInstantly(p, "app_shortlisted")).toBe(true);
    expect(emailsInstantly(p, "invite")).toBe(true);
    expect(emailsInstantly(p, "like")).toBe(false);
    expect(emailsInstantly(p, "comment")).toBe(false); // comments default to the summary
    expect(inDigest(p, "like")).toBe(true);
    expect(inDigest(p, "suggestion")).toBe(false);
  });

  it("sends nothing while paused, or with the group's email or in-app switch off", () => {
    const paused = { ...defaultPrefs(), paused: true };
    expect(emailsInstantly(paused, "app_rejected")).toBe(false);
    expect(inDigest(paused, "like")).toBe(false);
    const off = defaultPrefs();
    off.groups.applications.email = "off";
    off.groups.reactions.app = false;
    expect(emailsInstantly(off, "app_rejected")).toBe(false);
    expect(inDigest(off, "like")).toBe(false);
    expect(inDigest({ ...defaultPrefs(), digest: "off" }, "like")).toBe(false);
  });
});

describe("emailModeSql", () => {
  it("maps every type to its group and default in SQL", () => {
    const sql = emailModeSql("u.notif_prefs", "n.type");
    for (const t of TYPES) expect(sql).toContain(`WHEN '${t}' THEN '${groupOf(t).key}'`);
  });
});
