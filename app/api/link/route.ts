import { auth } from "@clerk/nextjs/server";
import { env } from "cloudflare:workers";
import { iconKey, imageKey, unfurl } from "@/lib/unfurl";

// For sites whose logo we don't have
const GLOBE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#737373" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></svg>`;

const headers = (type: string, maxAge: string) => ({
  "Content-Type": type,
  "Cache-Control": `public, max-age=${maxAge}`,
  // Files from other people's sites: opened directly, they may not run or load anything
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
});

/** The preview card for a link being typed in the composer: `{ url }` in, `{ card }` out (null when there's none). */
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });
  if (!(await env.WRITE_LIMIT.limit({ key: userId })).success)
    return new Response("Too many requests", { status: 429 });
  const input = (await request.json().catch(() => null)) as { url?: unknown } | null;
  return Response.json({ card: typeof input?.url === "string" ? await unfurl(input.url, userId) : null });
}

/** `?image=<id>`: a preview's picture. `?icon=<host>`: a site's logo. Public, because shared posts (/post/<id>) are too. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const image = query.get("image");
  if (image !== null) {
    // Only previews: `links/` also holds the logos, which change
    const obj = /^[0-9a-f-]{36}$/.test(image) ? await env.MEDIA.get(imageKey(image)) : null;
    if (!obj) return new Response("Not found", { status: 404 });
    return new Response(obj.body, { headers: headers(obj.httpMetadata!.contentType!, "31536000, immutable") });
  }
  const host = query.get("icon") ?? "";
  const obj = /^[a-z0-9.-]{1,253}$/.test(host) ? await env.MEDIA.get(iconKey(host)) : null;
  return obj
    ? new Response(obj.body, { headers: headers(obj.httpMetadata!.contentType!, "86400") })
    : new Response(GLOBE, { headers: headers("image/svg+xml", "300") }); // soon asked again: the logo may be on its way
}
