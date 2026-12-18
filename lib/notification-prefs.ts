/**
 * Who hears about what, and where. Pure (no server imports): the settings page, the delivery code and the tests share it.
 * Design and reasoning: docs/notifications.md.
 *
 * Each type belongs to one group, like LinkedIn's settings ("Comments and reactions", "Invitations to connect"...).
 * A group has an in-app switch and an email mode:
 * - instant: the types marked in INSTANT get their own email, shortly after, if still unread; the rest go to the digest
 * - digest:  everything waits for the unread-notifications digest (daily or weekly)
 * - off:     no email for this group
 */
import { TYPES, type NotificationType } from "./notification-format";

export type EmailMode = "instant" | "digest" | "off";
export type DigestCadence = "daily" | "weekly" | "off";

export type GroupKey =
  | "mentions"
  | "comments"
  | "reactions"
  | "network_posts"
  | "followers"
  | "invitations"
  | "pages"
  | "applications"
  | "hiring"
  | "suggestions";

export type Group = {
  key: GroupKey;
  section: "Posts and comments" | "Your network" | "Jobs" | "Tips";
  label: string;
  desc: string;
  types: NotificationType[];
  /** The default email mode: instant for what someone is waiting on, digest for social activity. */
  email: EmailMode;
  /** Never emailed, whatever is stored: suggestions are only worth a glance while you're already here. */
  inAppOnly?: true;
};

export const GROUPS: Group[] = [
  {
    key: "mentions",
    section: "Posts and comments",
    label: "Mentions",
    desc: "Someone @mentions you in a post or comment.",
    types: ["mention"],
    email: "instant",
  },
  {
    key: "comments",
    section: "Posts and comments",
    label: "Comments",
    desc: "Comments on your posts, and replies in conversations you joined.",
    types: ["comment", "thread"],
    email: "digest",
  },
  {
    key: "reactions",
    section: "Posts and comments",
    label: "Reactions and reposts",
    desc: "Someone reacts to or reposts your post.",
    types: ["like", "repost"],
    email: "digest",
  },
  {
    key: "network_posts",
    section: "Posts and comments",
    label: "Posts and jobs from your network",
    desc: "Connections and people you follow share a post or post a job.",
    types: ["post", "job"],
    email: "digest",
  },
  {
    key: "invitations",
    section: "Your network",
    label: "Invitations and connections",
    desc: "Someone invites you to connect, or accepts your invitation.",
    types: ["invite", "accept"],
    email: "instant",
  },
  {
    key: "followers",
    section: "Your network",
    label: "New followers",
    desc: "Someone starts following you.",
    types: ["follow"],
    email: "digest",
  },
  {
    key: "pages",
    section: "Your network",
    label: "Company pages",
    desc: "You're made an admin of a company page.",
    types: ["company_admin"],
    email: "instant",
  },
  {
    key: "applications",
    section: "Jobs",
    label: "Your applications",
    desc: "Your application is viewed, shortlisted or not selected, a screening is about to close, or a job stops hiring.",
    types: ["app_viewed", "app_shortlisted", "app_rejected", "interview_due", "job_closed"],
    email: "instant",
  },
  {
    key: "hiring",
    section: "Jobs",
    label: "Applicants for your jobs",
    desc: "Someone applies to a job you posted, or finishes its screening.",
    types: ["applicant", "screening_done"],
    email: "instant",
  },
  {
    key: "suggestions",
    section: "Tips",
    label: "Suggestions",
    desc: "Now and then, a tip to get more out of Hirely AI, like sharing your first post. Only in the app, never by email.",
    types: ["suggestion"],
    email: "off",
    inAppOnly: true,
  },
];

const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.types.map((t) => [t, g]))) as Record<
  NotificationType,
  Group
>;
export const groupOf = (type: NotificationType) => GROUP_OF[type];

/**
 * Types that are worth an email of their own (when their group is on "instant"). Everything else only ever goes out
 * in the digest. `delay`: seconds to wait first, so a notification read in the app in the meantime sends nothing
 * (escalation, not duplication). `always`: sent even if the badge was cleared, because it's a decision about them
 * that they'll want in their inbox. `maxActors`: past this many people on one notification (the 4th applicant to a job),
 * the rest go to the digest instead, like Indeed's "first few applicants, then a daily summary".
 */
export const INSTANT: Partial<Record<NotificationType, { delay: number; always?: boolean; maxActors?: number }>> = {
  mention: { delay: 15 * 60 },
  comment: { delay: 15 * 60 },
  invite: { delay: 15 * 60 },
  accept: { delay: 15 * 60 },
  company_admin: { delay: 5 * 60 },
  // A few minutes, so a misclick the recruiter fixes right away never reaches the candidate
  app_shortlisted: { delay: 5 * 60, always: true },
  app_rejected: { delay: 5 * 60, always: true },
  interview_due: { delay: 0, always: true },
  applicant: { delay: 10 * 60, maxActors: 3 },
  screening_done: { delay: 10 * 60, maxActors: 3 },
};

export const DIGEST_EVERY: Record<Exclude<DigestCadence, "off">, number> = {
  daily: 86_400_000,
  weekly: 7 * 86_400_000,
};

export type Prefs = {
  groups: Record<GroupKey, { app: boolean; email: EmailMode }>;
  digest: DigestCadence;
  /** Pause every notification email (account emails like sign-in codes and interview invites still go out). */
  paused: boolean;
};

const EMAIL_MODES: EmailMode[] = ["instant", "digest", "off"];
const CADENCES: DigestCadence[] = ["daily", "weekly", "off"];

export const defaultPrefs = (): Prefs => ({
  groups: Object.fromEntries(GROUPS.map((g) => [g.key, { app: true, email: g.email }])) as Prefs["groups"],
  digest: "daily",
  paused: false,
});

/** The stored JSON (users.notif_prefs) read with defaults for anything missing or malformed. */
export function parsePrefs(json: string | null | undefined): Prefs {
  const out = defaultPrefs();
  let raw: unknown;
  try {
    raw = json ? JSON.parse(json) : null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return out;
  const r = raw as { g?: Record<string, { app?: unknown; email?: unknown }>; digest?: unknown; paused?: unknown };
  for (const g of GROUPS) {
    const s = r.g?.[g.key];
    if (!s || typeof s !== "object") continue;
    if (s.app === 0 || s.app === false) out.groups[g.key].app = false;
    if (EMAIL_MODES.includes(s.email as EmailMode) && !g.inAppOnly) out.groups[g.key].email = s.email as EmailMode;
  }
  if (CADENCES.includes(r.digest as DigestCadence)) out.digest = r.digest as DigestCadence;
  out.paused = r.paused === 1 || r.paused === true;
  return out;
}

/** What gets stored: only the values that differ from the defaults, so changing a default later reaches everyone who never touched it. */
export function serializePrefs(p: Prefs): string | null {
  const g: Record<string, { app?: 0; email?: EmailMode }> = {};
  for (const group of GROUPS) {
    const s = p.groups[group.key];
    const entry: { app?: 0; email?: EmailMode } = {};
    if (!s.app) entry.app = 0;
    if (s.email !== group.email) entry.email = s.email;
    if (Object.keys(entry).length) g[group.key] = entry;
  }
  const out: Record<string, unknown> = {};
  if (Object.keys(g).length) out.g = g;
  if (p.digest !== "daily") out.digest = p.digest;
  if (p.paused) out.paused = 1;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

/** Untrusted input (a server action's argument) → valid prefs. Unknown keys and values fall back to the defaults. */
export const cleanPrefs = (input: unknown): Prefs => {
  const i = (input ?? {}) as Partial<Prefs>;
  const g = (i.groups ?? {}) as Record<string, { app?: unknown; email?: unknown }>;
  return parsePrefs(
    JSON.stringify({
      g: Object.fromEntries(
        GROUPS.map((x) => [x.key, { app: g[x.key]?.app === false ? 0 : 1, email: g[x.key]?.email }]),
      ),
      digest: i.digest,
      paused: i.paused === true ? 1 : 0,
    }),
  );
};

/** Would this type get its own email for someone with these prefs? (Prefs only: read state and timing come later.) */
export function emailsInstantly(p: Prefs, type: NotificationType) {
  const g = groupOf(type);
  return !p.paused && p.groups[g.key].app && p.groups[g.key].email === "instant" && !!INSTANT[type];
}

/** Does this type go in the digest for these prefs? (Anything emailed-capable that wasn't sent on its own.) */
export function inDigest(p: Prefs, type: NotificationType) {
  const g = groupOf(type);
  return !p.paused && p.digest !== "off" && p.groups[g.key].app && p.groups[g.key].email !== "off";
}

// ---- SQL ----
// Group keys and types are constants from this file, never user input, so they're safe to inline.

/** `CASE <typeCol> WHEN 'like' THEN 'reactions' ... END`: a notification's group in SQL. */
const groupCase = (typeCol: string) =>
  `CASE ${typeCol} ${TYPES.map((t) => `WHEN '${t}' THEN '${groupOf(t).key}'`).join(" ")} END`;

/** SQL: 1 when the user whose notif_prefs is `prefsCol` keeps in-app notifications for `type` on. */
export const inAppSql = (prefsCol: string, type: NotificationType) =>
  `COALESCE(json_extract(${prefsCol}, '$.g.${groupOf(type).key}.app'), 1) = 1`;

/** SQL: the email mode ('instant' | 'digest' | 'off') of a notification row's group for its recipient. */
export const emailModeSql = (prefsCol: string, typeCol: string) =>
  `COALESCE(json_extract(${prefsCol}, '$.g.' || ${groupCase(typeCol)} || '.email'), CASE ${typeCol} ${TYPES.map((t) => `WHEN '${t}' THEN '${groupOf(t).email}'`).join(" ")} END)`;
