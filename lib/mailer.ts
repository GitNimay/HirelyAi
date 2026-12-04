import { createClerkClient } from "@clerk/backend";
import { env } from "cloudflare:workers";

export type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Resend tags (analytics in their dashboard): letters, numbers, _ and - only */
  tag?: string;
};

/**
 * Sends through Resend. Without RESEND_API_KEY (local dev, previews, tests) nothing leaves: the mail is logged instead,
 * so the whole flow can be exercised without an account. Throws on a transient failure (rate limit, Resend down) so the
 * queue retries; a rejected address is logged and dropped, since retrying won't fix it.
 */
export async function sendMail(m: Mail): Promise<"sent" | "logged" | "rejected"> {
  if (!env.RESEND_API_KEY) {
    console.info(JSON.stringify({ msg: "email not sent (no RESEND_API_KEY)", subject: m.subject, tag: m.tag ?? null }));
    return "logged";
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [m.to],
      subject: m.subject,
      html: m.html,
      text: m.text,
      ...(m.headers ? { headers: m.headers } : {}),
      ...(m.tag ? { tags: [{ name: "category", value: m.tag }] } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return "sent";
  const detail = await res.text().catch(() => "");
  if (res.status === 429 || res.status >= 500) throw new Error(`resend ${res.status}: ${detail}`);
  console.error("resend rejected", res.status, detail);
  return "rejected";
}

/**
 * The member's primary email, only if Clerk has it verified (so a typo'd or someone else's address never gets mail).
 * Read from Clerk at send time rather than copied into D1: it's always current, and D1 holds no addresses to leak.
 * Null when they have none, or the account is gone.
 */
export async function recipientEmail(userId: string): Promise<string | null> {
  const clerk = createClerkClient({
    secretKey: env.CLERK_SECRET_KEY,
    publishableKey: env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  });
  try {
    const u = await clerk.users.getUser(userId);
    const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId);
    return primary?.verification?.status === "verified" ? primary.emailAddress : null;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404) return null; // deleted account
    throw e; // Clerk busy or down: let the queue retry
  }
}

// ---- Unsubscribe links ----
// A link in an email has to work without signing in (RFC 8058 one-click: the mail provider POSTs it), so it carries an
// HMAC of what it turns off. The key is derived from the Clerk secret for this one purpose, so no new secret to set up.

/** What a link turns off: one group's emails, the digest, or every notification email. */
export type UnsubScope = string; // a GroupKey, "digest" or "all"

const encoder = new TextEncoder();
const b64url = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function unsubKey() {
  const root = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.CLERK_SECRET_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const derived = await crypto.subtle.sign("HMAC", root, encoder.encode("hirely email unsubscribe v1"));
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function unsubToken(userId: string, scope: UnsubScope) {
  return b64url(await crypto.subtle.sign("HMAC", await unsubKey(), encoder.encode(`${userId}\n${scope}`))).slice(0, 32);
}

/** Constant-time check of a token from a link. */
export async function validUnsub(userId: string, scope: UnsubScope, token: string) {
  const want = await unsubToken(userId, scope);
  if (token.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export async function unsubUrl(userId: string, scope: UnsubScope) {
  const q = new URLSearchParams({ u: userId, s: scope, t: await unsubToken(userId, scope) });
  return `${env.APP_URL}/api/email/unsubscribe?${q}`;
}

/** Headers that give Gmail, Yahoo and Apple Mail their own "Unsubscribe" button (RFC 2369 + RFC 8058 one-click). */
export const unsubHeaders = (url: string) => ({
  "List-Unsubscribe": `<${url}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});
