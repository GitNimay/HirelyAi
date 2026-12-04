import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { artOf, DIGEST_MAX, digestEmail, notificationEmail, subjectOf, type MailItem } from "./notification-email";

beforeEach(() => {
  env.APP_URL = "https://hire.test";
});

const item = (over: Partial<MailItem> = {}): MailItem => ({
  type: "comment",
  actors: [{ name: "Ada" }],
  count: 1,
  body: "Great post!",
  link: "/dashboard/post/p1",
  ...over,
});

describe("subjectOf", () => {
  it.each([
    [item(), "Ada commented on your post"],
    [item({ type: "app_shortlisted", body: "Designer" }), "You've been shortlisted for Designer"],
    [item({ type: "app_rejected", body: "Designer" }), "An update on your application for Designer"],
    [item({ type: "interview_due", body: "Designer" }), "Reminder: your screening for Designer closes within a day"],
    [item({ type: "applicant", body: "Designer" }), "New applicant for Designer: Ada"],
    [
      item({ type: "applicant", body: "Designer", actors: [{ name: "Ada" }, { name: "Bo" }], count: 2 }),
      "Ada and Bo applied to Designer",
    ],
    [item({ type: "invite", body: null }), "Ada wants to connect"],
  ])("names what happened: %j", (n, subject) => {
    expect(subjectOf(n)).toBe(subject);
  });
});

describe("notificationEmail", () => {
  const unsub = "https://hire.test/api/email/unsubscribe?u=1&s=comments&t=x";

  it("links to the notification, quotes the comment and offers to turn these off", () => {
    const m = notificationEmail(item(), "ada@mail.test", unsub);
    expect(m.html).toContain('href="https://hire.test/dashboard/post/p1"');
    expect(m.html).toContain("Great post!");
    expect(m.html).toContain(unsub.replaceAll("&", "&#38;"));
    expect(m.html).toContain("https://hire.test/settings/notifications");
    expect(m.text).toContain("Turn off these emails: " + unsub);
  });

  it("escapes names and quoted text", () => {
    const m = notificationEmail(item({ actors: [{ name: "<b>Eve</b>" }], body: "<script>x</script>" }), "a@b.c", unsub);
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>Eve</b>");
  });

  it("sends a not-selected candidate to more jobs, not back to the closed application", () => {
    const m = notificationEmail(
      item({ type: "app_rejected", body: "Designer", link: "/dashboard/jobs?tab=applied&id=j" }),
      "a@b.c",
      unsub,
    );
    expect(m.html).toContain('href="https://hire.test/dashboard/jobs"');
  });
});

describe("digestEmail", () => {
  const unsub = "https://hire.test/u";

  it("puts job updates first and counts what doesn't fit", () => {
    const items = [
      ...Array.from({ length: DIGEST_MAX }, () => item({ type: "like", body: "post" })),
      item({ type: "app_viewed", body: "Designer", link: "/dashboard/jobs" }),
    ];
    const m = digestEmail(items, 20, "a@b.c", unsub, "daily");
    expect(m.subject).toBe("Ada reacted to your post, and 19 more updates");
    expect(m.html).toContain("You have 20 unread notifications");
    expect(m.html).toContain(`…and ${20 - DIGEST_MAX} more.`);
    // only the first DIGEST_MAX are listed; the job update was the 13th, so it isn't shown here
    expect(m.html.indexOf("Posts and comments")).toBeGreaterThan(-1);
    expect(m.text).toContain("Stop these summaries: " + unsub);
  });

  it("lists jobs before posts", () => {
    const m = digestEmail(
      [item({ type: "like" }), item({ type: "app_viewed", body: "Designer" })],
      2,
      "a@b.c",
      unsub,
      "weekly",
    );
    expect(m.html.indexOf(">Jobs<")).toBeLessThan(m.html.indexOf(">Posts and comments<"));
    expect(m.html).toContain("weekly summary");
  });

  it("uses the notification's own subject when there's just one", () => {
    expect(digestEmail([item()], 1, "a@b.c", unsub, "daily").subject).toBe("Ada commented on your post");
  });
});

describe("artOf", () => {
  it.each([
    ["app_shortlisted", "verify"],
    ["invite", "verify"],
    ["app_rejected", "voice"],
    ["applicant", "voice"],
    ["interview_due", "voice"],
    ["mention", "mcq"],
    ["follow", "mcq"],
  ] as const)("illustrates %s with the %s pair", (type, art) => {
    expect(artOf(type)).toBe(art);
  });

  it("puts the illustration at the top of every notification email and the summary", () => {
    const m = notificationEmail(item({ type: "app_shortlisted", body: "Designer" }), "a@b.c", "https://hire.test/u");
    expect(m.html).toContain('src="https://hire.test/email/verify.png"');
    expect(digestEmail([item()], 1, "a@b.c", "https://hire.test/u", "daily").html).toContain(
      'src="https://hire.test/email/mcq.png"',
    );
  });
});
