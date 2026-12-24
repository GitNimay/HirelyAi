/**
 * @mentions in posts and comments: "@ada-lovelace" is a member's profile handle (/in/<handle>, lib/profile-fields.ts
 * slugify: lowercase letters, digits and inner hyphens). Pure, so the feed renders them and the server notifies with
 * the same rules.
 */

import { findLinks } from "./links";

/** At most this many people are notified per post or comment, so a pasted list can't become a spam cannon. */
export const MAX_MENTIONS = 10;

// Not after a word character, @, / or . (emails, URLs and "a@b" aren't mentions); a handle can't end in a hyphen
const MENTION = /(^|[^\w@/.])@([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)(?![\w@-])/gi;

/** Handles mentioned in `text`, lowercased, in order of first appearance, without duplicates. */
export function mentionedHandles(text: string): string[] {
  const out = new Set<string>();
  for (const p of splitMentions(text)) {
    if (p.t === "mention") out.add(p.handle);
    if (out.size >= MAX_MENTIONS) break;
  }
  return [...out];
}

export type Piece =
  | { t: "text"; text: string }
  | { t: "mention"; text: string; handle: string }
  | { t: "link"; text: string; url: string };

/**
 * `text` cut into plain runs, web links and mentions, for rendering. Joined back, it's the input.
 * Links first: an "@name" inside an address is part of the address.
 */
export function splitMentions(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const l of findLinks(text)) {
    out.push(...mentionsIn(text.slice(last, l.index)), { t: "link", text: l.text, url: l.url });
    last = l.index + l.text.length;
  }
  return [...out, ...mentionsIn(text.slice(last))];
}

function mentionsIn(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const start = m.index + m[1].length;
    if (start > last) out.push({ t: "text", text: text.slice(last, start) });
    out.push({ t: "mention", text: `@${m[2]}`, handle: m[2].toLowerCase() });
    last = start + m[2].length + 1;
  }
  if (last < text.length) out.push({ t: "text", text: text.slice(last) });
  return out;
}
