import { env, exports, waitUntil } from "cloudflare:workers";
import { cardUrl, findLinks, linkHost, linkUrl, type LinkCard } from "./links";
import { claimUploadBytes } from "./upload-quota";

/**
 * Link previews. The page is read by the server, and its image and logo are copied to R2, so readers never load anything
 * from a site just because someone linked to it (no IP leak, no tracking pixel, no hotlink that breaks later).
 *
 * The address comes from a member, so every hop is checked before it's fetched (publicUrl), and time and size are capped.
 * Names that resolve to private addresses are refused by Cloudflare itself on every Worker fetch():
 * https://developers.cloudflare.com/workers/runtime-apis/fetch/#outbound-fetch-ip-protections
 */
const TTL = 7 * 86_400_000;
const TIMEOUT = 8000;
const MAX_HOPS = 5;
const MAX_HTML = 1.5 * 1024 * 1024; // YouTube's tags start 830 KB in
const MAX_IMAGE = 5 * 1024 * 1024; // same as X
const MAX_ICON = 256 * 1024;
const MAX_LOGOS = 4; // links per text we fetch a logo for
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
// SVG is fine for logos: only ever drawn by <img>, and the route serves it sandboxed
const ICON_TYPES = [...IMAGE_TYPES, "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"];

export const imageKey = (id: string) => `links/${id}`;
export const iconKey = (host: string) => `links/icons/${host}`;
const imagePath = (key: string | null) => (key ? `/api/link?image=${key.slice("links/".length)}` : null);

type Row = { url: string; title: string; description: string | null; image_key: string | null; fetched_at: number };
export const toCard = (r: Omit<Row, "fetched_at">): LinkCard => ({
  url: r.url,
  title: r.title,
  description: r.description,
  image: imagePath(r.image_key),
});

/** This app's own hosts. */
const isOurs = (host: string) => env.TURNSTILE_HOSTNAMES.split(",").some((h) => h.trim() === host);

/** An address we're willing to fetch, or null. */
function publicUrl(raw: string) {
  const url = linkUrl(raw);
  if (!url) return null;
  const u = new URL(url);
  // The rest of our zone is skipped, because fetch() to it goes around Cloudflare's front door (WAF, Access) straight to
  // the origin. This app's own pages are read without the network (load).
  const zone = new URL(env.APP_URL).hostname.split(".").slice(-2).join(".");
  const zoned = u.hostname === zone || u.hostname.endsWith(`.${zone}`);
  return u.port || (zoned && !isOurs(u.hostname)) ? null : url;
}

/** fetch(), except that our own pages come from this same Worker, as a signed-out visitor sees them. */
async function load(url: string, init: RequestInit) {
  if (!isOurs(new URL(url).hostname)) return fetch(url, init);
  const file = await env.ASSETS.fetch(url, init);
  if (file.status !== 404) return file;
  await file.body?.cancel();
  return exports.default.fetch(url, init);
}

/** GET that follows redirects itself, so each new address is checked too. Null unless it ends in a 2xx. */
async function get(start: string, accept: string, signal: AbortSignal) {
  let next = start;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const url = publicUrl(next);
    if (!url) return null;
    const res = await load(url, {
      redirect: "manual",
      signal,
      headers: { Accept: accept, "User-Agent": `Mozilla/5.0 (compatible; HirelyAIBot/1.0; +${env.APP_URL})` },
    });
    if (res.ok && res.body) return { url, res };
    await res.body?.cancel();
    const to = res.headers.get("Location");
    if (res.status < 300 || res.status > 399 || !to) return null;
    next = new URL(to, url).href;
  }
  return null;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** HTMLRewriter hands text over as written in the source: "Tom &amp; Jerry". */
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
const clean = (s: string | undefined, max: number) =>
  decode(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

type Page = { url: string; title: string; description: string; image: string | null; icons: string[] };

/** What the page's <head> says about it. Stops reading at <body>. */
async function readPage(start: string, signal: AbortSignal): Promise<Page | null> {
  const got = await get(start, "text/html,application/xhtml+xml", signal);
  if (!got) return null;
  if (!/^(text\/html|application\/xhtml\+xml)/i.test(got.res.headers.get("Content-Type") ?? "")) {
    await got.res.body!.cancel();
    return null;
  }
  const meta: Record<string, string> = Object.create(null);
  const icons: { href: string; rank: number }[] = [];
  let title = "";
  let done = false;
  const out = new HTMLRewriter()
    .on("meta", {
      element(e) {
        const key = (e.getAttribute("property") ?? e.getAttribute("name"))?.toLowerCase();
        const value = e.getAttribute("content");
        if (!done && key && value) meta[key] ??= value;
      },
    })
    .on("title", {
      text(t) {
        if (!done && title.length < 1000) title += t.text;
      },
    })
    .on("link[rel][href]", {
      element(e) {
        const rel = e.getAttribute("rel")!.toLowerCase().split(/\s+/);
        const apple = rel.includes("apple-touch-icon");
        if (done || (!apple && !rel.includes("icon"))) return;
        const size = parseInt(e.getAttribute("sizes") ?? "", 10);
        // Sharp at 16-20px on a phone but not a poster: 32-192px first, then ones that don't say (or SVG), then tiny ones
        const rank = size >= 32 && size <= 192 ? 0 : apple ? 1 : size ? 3 : 2;
        icons.push({ href: decode(e.getAttribute("href")!), rank });
      },
    })
    .on("body", {
      element() {
        done = true;
      },
    })
    .transform(got.res);
  const reader = out.body!.getReader();
  for (let size = 0; !done && size < MAX_HTML;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});

  const image = decode(meta["og:image:secure_url"] ?? meta["og:image"] ?? meta["twitter:image"] ?? "").trim();
  return {
    url: got.url,
    title: clean(meta["og:title"] ?? meta["twitter:title"] ?? title, 200),
    description: clean(meta["og:description"] ?? meta["twitter:description"] ?? meta.description, 300),
    image: image && URL.canParse(image, got.url) ? new URL(image, got.url).href : null,
    icons: icons
      .sort((a, b) => a.rank - b.rank)
      .filter((i) => URL.canParse(i.href, got.url))
      .map((i) => new URL(i.href, got.url).href),
  };
}

/** The file at `url` if it's one of `types` and no bigger than `max`. */
async function download(url: string, types: string[], max: number, signal: AbortSignal) {
  // Small logos are often inlined in the page: fetch() reads data: URLs without touching the network
  const res = url.startsWith("data:") ? await fetch(url) : (await get(url, "image/*", signal))?.res;
  if (!res?.body) return null;
  const type = res.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let ok = types.includes(type) && !(Number(res.headers.get("Content-Length")) > max);
  while (ok) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    ok = size <= max; // Content-Length can be missing, or a lie
  }
  if (!ok || !size) {
    await reader.cancel().catch(() => {});
    return null;
  }
  return { type, bytes: await new Blob(chunks as BlobPart[]).arrayBuffer() };
}

async function saveImage(url: string, userId: string, signal: AbortSignal) {
  const file = await download(url, IMAGE_TYPES, MAX_IMAGE, signal);
  // Counts as the member's upload, so previews can't be used to fill the bucket
  if (!file || !(await claimUploadBytes(userId, file.bytes.byteLength))) return null;
  const key = imageKey(crypto.randomUUID());
  await env.MEDIA.put(key, file.bytes, { httpMetadata: { contentType: file.type } });
  return key;
}

const hasIcon = async (url: string) => {
  const obj = await env.MEDIA.head(iconKey(linkHost(url)));
  return !!obj && Date.now() - obj.uploaded.getTime() < TTL;
};

/** Keeps the logo of `url`'s site. `page` is null when the page itself couldn't be read (many answer bots with a 403). */
async function saveIcon(url: string, page: Page | null, signal: AbortSignal) {
  const host = linkHost(url);
  // A short link that lands on another site must not hand that site's logo to everyone else's bit.ly links
  const own = page && linkHost(page.url) === host ? page.icons.slice(0, 3) : [];
  for (const href of [...own, new URL("/favicon.ico", url).href]) {
    const file = await download(href, ICON_TYPES, MAX_ICON, signal).catch(() => null);
    if (!file) continue;
    await env.MEDIA.put(iconKey(host), file.bytes, { httpMetadata: { contentType: file.type } });
    return;
  }
}

/** The card for a link, fetched on first use and again after a week. Null when the page can't be read or has no title. */
export async function unfurl(raw: string, userId: string): Promise<LinkCard | null> {
  const url = cardUrl(raw);
  if (!url) return null;
  const old = await env.DB.prepare("SELECT * FROM link_previews WHERE url = ?").bind(url).first<Row>();
  if (old && Date.now() - old.fetched_at < TTL) return toCard(old);

  const signal = AbortSignal.timeout(TIMEOUT);
  const page = await readPage(url, signal).catch(() => null);
  const [image] = await Promise.all([
    page?.title && page.image ? saveImage(page.image, userId, signal).catch(() => null) : null,
    hasIcon(url)
      .then((has) => (has ? undefined : saveIcon(url, page, signal)))
      .catch(() => {}),
  ]);
  // The site is down or changed its mind about bots: last week's card is better than none
  if (!page?.title) return old && toCard(old);

  const row = {
    url,
    title: page.title,
    description: page.description || null,
    image_key: image ?? old?.image_key ?? null,
  };
  await env.DB.prepare(
    `INSERT INTO link_previews (url, title, description, image_key, fetched_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (url) DO UPDATE SET title = excluded.title, description = excluded.description,
       image_key = excluded.image_key, fetched_at = excluded.fetched_at`,
  )
    .bind(row.url, row.title, row.description, row.image_key, Date.now())
    .run();
  if (image && old?.image_key) await env.MEDIA.delete(old.image_key);
  return toCard(row);
}

/** After the response: fetch the logos of the sites `text` links to, for the ones we don't have yet. */
export function saveLogos(text: string) {
  const sites = new Map(findLinks(text).map((l) => [linkHost(l.url), l.url]));
  if (!sites.size) return;
  waitUntil(
    Promise.allSettled(
      [...sites.values()].slice(0, MAX_LOGOS).map(async (url) => {
        if (await hasIcon(url)) return;
        const signal = AbortSignal.timeout(TIMEOUT);
        await saveIcon(url, await readPage(url, signal).catch(() => null), signal);
      }),
    ),
  );
}
