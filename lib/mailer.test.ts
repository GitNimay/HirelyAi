import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendMail, unsubHeaders, unsubToken, unsubUrl, validUnsub } from "./mailer";

beforeEach(() => {
  Object.assign(env, {
    RESEND_API_KEY: "re_test",
    MAIL_FROM: "Hirely AI <hi@hire.test>",
    APP_URL: "https://hire.test",
    CLERK_SECRET_KEY: "sk_test_mailer",
  });
});

const mail = { to: "ada@mail.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("sendMail", () => {
  it("logs instead of sending when there's no Resend key", async () => {
    env.RESEND_API_KEY = "";
    const fetch = vi.spyOn(globalThis, "fetch");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await sendMail(mail)).toBe("logged");
    expect(fetch).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalled();
  });

  it("posts to Resend with the unsubscribe headers and a category tag", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const headers = unsubHeaders("https://hire.test/api/email/unsubscribe?x");
    expect(await sendMail({ ...mail, headers, tag: "invite" })).toBe("sent");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({
      from: env.MAIL_FROM,
      to: [mail.to],
      headers,
      tags: [{ name: "category", value: "invite" }],
    });
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("throws on a transient failure so the queue retries, and drops a rejected address", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("busy", { status: 503 }));
    await expect(sendMail(mail)).rejects.toThrow("resend 503");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("bad", { status: 422 }));
    expect(await sendMail(mail)).toBe("rejected");
  });
});

describe("unsubscribe tokens", () => {
  it("accepts its own token and nothing else", async () => {
    const t = await unsubToken("user_1", "comments");
    expect(await validUnsub("user_1", "comments", t)).toBe(true);
    expect(await validUnsub("user_2", "comments", t)).toBe(false);
    expect(await validUnsub("user_1", "all", t)).toBe(false);
    expect(await validUnsub("user_1", "comments", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBe(false);
    expect(await validUnsub("user_1", "comments", "")).toBe(false);
  });

  it("changes with the server secret", async () => {
    const before = await unsubToken("user_1", "all");
    env.CLERK_SECRET_KEY = "sk_test_other";
    expect(await unsubToken("user_1", "all")).not.toBe(before);
  });

  it("builds a link on the app's own URL", async () => {
    const url = new URL(await unsubUrl("user_1", "digest"));
    expect(url.origin + url.pathname).toBe("https://hire.test/api/email/unsubscribe");
    expect(url.searchParams.get("s")).toBe("digest");
    expect(await validUnsub("user_1", "digest", url.searchParams.get("t")!)).toBe(true);
  });
});
