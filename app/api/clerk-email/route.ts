import { env } from "cloudflare:workers";
import { esc, layout, MONO, p } from "@/lib/email";

/**
 * Clerk `email.created` webhook: sends Clerk's emails through Resend in our own template instead of Clerk's default.
 * Only emails whose template has "Delivered by Clerk" turned off reach us undelivered; the rest are skipped.
 */
export async function POST(req: Request) {
  // Public endpoint: drop unsigned or oversized requests before buffering the body
  if (!req.headers.get("svix-signature") || Number(req.headers.get("Content-Length") ?? 0) > MAX_BODY)
    return new Response("Bad request", { status: 400 });
  // Content-Length can be missing (chunked) or lie, so the cap is also enforced on the bytes actually read
  const body = await readCapped(req, MAX_BODY);
  if (body === null) return new Response("Bad request", { status: 400 });
  if (!(await verified(req.headers, body))) return new Response("Bad signature", { status: 400 });
  const { type, data } = JSON.parse(body);
  if (type !== "email.created" || data.delivered_by_clerk) return new Response(null, { status: 204 });

  const code: string | undefined = data.data?.otp_code;
  const mail = code
    ? codeEmail(data.slug, code, data.to_email_address)
    : data.body_plain
      ? textEmail(data.slug, data.subject, data.body_plain, data.to_email_address)
      : { subject: data.subject, html: data.body, text: data.body_plain };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [data.to_email_address], ...mail }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return new Response(null, { status: 204 });
  console.error("clerk-email resend", res.status, await res.text().catch(() => ""));
  // 5xx makes Svix retry; a rejected address won't get better
  return new Response(null, { status: res.status === 429 || res.status >= 500 ? 502 : 204 });
}

function codeEmail(slug: string, code: string, to: string) {
  const reset = slug === "reset_password_code";
  const subject = `${code} is your Hirely AI ${reset ? "password reset" : "verification"} code`;
  const heading = reset ? "Reset your password" : "Confirm your email";
  const intro = reset
    ? "Enter this code to reset your password."
    : "Enter this code in the window where you're signing up.";
  const note = "It expires in 10 minutes. If you didn't ask for it, you can safely ignore this email.";
  const digits = code.replace(/\D/g, "");
  const html = layout({
    art: reset ? "reset" : "verify",
    heading,
    body:
      p(intro) +
      p(digits, 28, `font-family:${MONO};font-size:40px;line-height:48px;font-weight:500;letter-spacing:0.28em`) +
      p(note),
    to,
    reason: "You're receiving it because someone used this address on Hirely AI.",
  });
  return { subject, html, text: `${heading}\n\n${intro}\n\n${digits}\n\n${note}` };
}

/** Clerk's account emails that touch the password or security, illustrated with the "reset" pair; the rest get "verify". */
const SECURITY = /password|reset|security|new_device|sign_in_from|primary_email/;

/**
 * Every other Clerk email (magic links, invitations, password changed...) in our template too, with the illustrated
 * pair on top like every other Hirely AI email. Built from Clerk's plain-text version: each paragraph becomes one of
 * ours, and its links stay clickable. The plain text goes out unchanged.
 */
function textEmail(slug: string, subject: string, plain: string, to: string) {
  const paras = plain
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const link = (t: string) =>
    esc(t)
      // Text is escaped first, so a URL's & is &#38; here; punctuation after a URL ends the sentence, not the link
      .replace(/https?:\/\/[^\s<>"&#]+(?:&#38;[^\s<>"&#]+)*/g, (m) => {
        const [, u, tail] = /^(.*?)([.,;:!?)]*)$/.exec(m)!;
        return `<a href="${u}" style="color:#0068d6;text-decoration:underline;word-break:break-all">${u}</a>${tail}`;
      })
      .replace(/\n/g, "<br>");
  const html = layout({
    art: SECURITY.test(slug ?? "") ? "reset" : "verify",
    heading: esc(subject),
    body: paras.map((x, i) => p(link(x), i === paras.length - 1 ? 28 : 16)).join(""),
    to,
    reason: "You're receiving it because of your Hirely AI account.",
  });
  return { subject, html, text: plain };
}

const MAX_BODY = 256_000;

/** The body as text, or null once it passes `max` bytes (stops reading there instead of buffering the rest). */
async function readCapped(req: Request, max: number) {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    read += value.byteLength;
    if (read > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Svix signature check (what Clerk signs webhooks with), on WebCrypto instead of the svix package. */
async function verified(h: Headers, body: string) {
  const [id, ts, sigs] = ["svix-id", "svix-timestamp", "svix-signature"].map((k) => h.get(k));
  if (!id || !ts || !sigs || !(Math.abs(Date.now() / 1000 - Number(ts)) <= 300)) return false; // NaN fails too
  const secret = Uint8Array.from(atob(env.CLERK_WEBHOOK_SECRET.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return (
    await Promise.all(
      sigs
        .split(" ")
        .map((s) => s.split(",")[1])
        .filter(Boolean)
        .map((s) => {
          try {
            return crypto.subtle.verify(
              "HMAC",
              key,
              Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
              new TextEncoder().encode(`${id}.${ts}.${body}`),
            );
          } catch {
            return false;
          }
        }),
    )
  ).some(Boolean);
}
