/**
 * Web links in posts and comments. Pure: the composer, the feed and the server find and shorten them by the same rules.
 */

/** A link's preview card, from the page's Open Graph tags (lib/unfurl.ts). `image` is a path on our own origin. */
export type LinkCard = { url: string; title: string; description: string | null; image: string | null };

// No lookbehind: Safari before 16.4 can't parse one
const LINK = /(^|[^\w@./-])((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
const PUBLIC_HOST = /^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/; // a real domain: no IP addresses, no "localhost"

/** "www.a.com" → "https://www.a.com/". Null for anything that isn't a plain web address on a public domain. */
export function linkUrl(raw: string): string | null {
  try {
    const u = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw);
    // "https://google.com@evil.com" reads as Google but opens evil.com
    const ok = /^https?:$/.test(u.protocol) && !u.username && !u.password && PUBLIC_HOST.test(u.hostname);
    return ok && u.href.length <= 2048 ? u.href : null;
  } catch {
    return null;
  }
}

/** The address a preview is stored under: `#fragment` never reaches the server, so it can't change the page. */
export const cardUrl = (raw: string) => linkUrl(raw)?.replace(/#.*$/, "") ?? null;

/** Punctuation that ends the sentence, not the address: "(see https://a.com/b)." A paired ")" stays, as on Wikipedia. */
function trimEnd(s: string) {
  let extra = s.split(")").length - s.split("(").length;
  let end = s.length;
  for (; end > 0; end--) {
    const c = s[end - 1];
    if (c === ")" && extra > 0) extra--;
    else if (!".,;:!?'”’…]}*".includes(c)) break;
  }
  return s.slice(0, end);
}

/** Every link in `text`: where it is, what was typed, and where it goes. */
export function findLinks(text: string): { index: number; text: string; url: string }[] {
  return [...text.matchAll(LINK)].flatMap((m) => {
    const typed = trimEnd(m[2]);
    const url = linkUrl(typed);
    return url ? { index: m.index + m[1].length, text: typed, url } : [];
  });
}

/** The link a post previews: its first. */
export const previewUrl = (text: string) => {
  const first = findLinks(text)[0];
  return first ? cardUrl(first.url) : null;
};

/** "www.github.com" → "github.com": what people know the site as, and the name its logo is stored under. */
export const linkHost = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** "https://www.github.com/vercel/next.js?tab=readme" → "github.com/vercel/next.js…". The host is never cut: it says where you'd go. */
export function shortLink(url: string) {
  const u = new URL(url);
  const path = u.pathname === "/" ? "" : u.pathname;
  const cut = path.length > 24;
  return linkHost(url) + (cut ? path.slice(0, 23) : path) + (cut || u.search || u.hash ? "…" : "");
}

/** The site's logo, or a globe when we don't have it (app/api/link/route.ts). */
export const linkIcon = (url: string) => `/api/link?icon=${encodeURIComponent(linkHost(url))}`;
