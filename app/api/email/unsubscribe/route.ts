import { env } from "cloudflare:workers";
import { validUnsub } from "@/lib/mailer";
import { GROUPS } from "@/lib/notification-prefs";
import { unsubscribe } from "@/lib/notifications";

/**
 * Unsubscribe links in notification emails (lib/mailer.ts unsubUrl). They work signed out: the HMAC in the link is the
 * authorization, and it can only turn emails off.
 * - POST: what Gmail, Yahoo and Apple Mail send for their own "Unsubscribe" button (RFC 8058 one-click), and what the
 *   confirm button below sends. Applied right away.
 * - GET: a click on the link in the email. Shows a confirm button instead of acting, because mail scanners and link
 *   previews open every link in a message and must not unsubscribe anyone.
 */

const what = (scope: string) =>
  scope === "all"
    ? "all notification emails"
    : scope === "digest"
      ? "the unread-notifications summary"
      : `emails about ${GROUPS.find((g) => g.key === scope)?.label.toLowerCase() ?? "this"}`;

const known = (scope: string) => scope === "all" || scope === "digest" || GROUPS.some((g) => g.key === scope);

async function check(url: URL) {
  const u = url.searchParams.get("u") ?? "";
  const s = url.searchParams.get("s") ?? "";
  const t = url.searchParams.get("t") ?? "";
  return u && known(s) && (await validUnsub(u, s, t)) ? { userId: u, scope: s } : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} | Hirely AI</title>
<style>body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#f7f7f4;color:#1c1c19}
main{max-width:440px;margin:15vh auto 0;padding:40px 32px;background:#fff;border:1px solid #e4e4de}h1{margin:0 0 12px;font-size:22px;font-weight:500}
p{margin:0 0 20px;color:#65655f}button{font:inherit;font-weight:500;padding:10px 20px;border-radius:999px;border:0;background:#1c1c19;color:#fff;cursor:pointer}
a{color:#0068d6}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );

const invalid = () =>
  page(
    "This link doesn't work",
    `<p>It may have been copied incompletely. You can change which emails you get in <a href="${env.APP_URL}/settings/notifications">notification settings</a>.</p>`,
    400,
  );

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ok = await check(url);
  if (!ok) return invalid();
  return page(
    "Unsubscribe?",
    `<p>You'll stop getting ${esc(what(ok.scope))}. Notifications in the app don't change.</p>
<form method="post" action="${esc(url.pathname + url.search)}"><button type="submit">Unsubscribe</button></form>`,
  );
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const ok = await check(url);
  if (!ok) return invalid();
  await unsubscribe(ok.userId, ok.scope);
  return page(
    "You're unsubscribed",
    `<p>You won't get ${esc(what(ok.scope))} anymore. Changed your mind? Turn them back on in
<a href="${env.APP_URL}/settings/notifications">notification settings</a>.</p>`,
  );
}
