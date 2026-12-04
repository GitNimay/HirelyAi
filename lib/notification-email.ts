import { env } from "cloudflare:workers";
import { esc, layout, MUTED, p, SANS, type Art } from "./email";
import {
  categoryOf,
  hasPreview,
  isSystem,
  sentence,
  verb,
  who,
  type Actor,
  type Category,
  type NotificationType,
} from "./notification-format";
import { groupOf } from "./notification-prefs";

/**
 * The illustrated pair at the top (public/email, the same art as the interview emails), by mood: the cheering pair for
 * good news, the calm pair for hiring and screening updates, the playful pair for social activity and the summary.
 */
export function artOf(type: NotificationType): Art {
  if (["app_shortlisted", "invite", "accept", "company_admin"].includes(type)) return "verify";
  if (categoryOf(type) === "jobs") return "voice";
  return "mcq";
}

/** What an email needs to know about a notification (a subset of lib/notifications.ts Notification). */
export type MailItem = {
  type: NotificationType;
  actors: Pick<Actor, "name">[];
  count: number;
  body: string | null;
  link: string;
};

const LINK = "color:#0068d6;text-decoration:underline";
const abs = (link: string) => `${env.APP_URL}${link}`;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The sentence as HTML, people in bold: "<b>Ada and Bo</b> reacted to your post". */
const html = (n: MailItem) =>
  isSystem(n.type)
    ? esc(verb(n.type, n.body))
    : `<strong style="font-weight:600">${esc(who(n.actors, n.count))}</strong> ${esc(verb(n.type, n.body))}`;

const line = (n: MailItem) => sentence(n.type, n.actors, n.count, n.body);

/** Subject lines say what happened and who did it, so the inbox list alone is useful (and never "You have a notification"). */
export function subjectOf(n: MailItem) {
  const people = who(n.actors, n.count);
  switch (n.type) {
    case "app_shortlisted":
      return `You've been shortlisted for ${n.body}`;
    case "app_rejected":
      return `An update on your application for ${n.body}`;
    case "interview_due":
      return `Reminder: your screening for ${n.body} closes within a day`;
    case "applicant":
      return n.count > 1 ? `${people} applied to ${n.body}` : `New applicant for ${n.body}: ${people}`;
    case "invite":
      return `${people} wants to connect`;
    default:
      return clip(line(n), 120);
  }
}

/** A sentence or two of context after the headline, where the event alone leaves the reader wondering what next. */
function nextStep(type: NotificationType): string | null {
  switch (type) {
    case "app_shortlisted":
      return "The hiring team liked what they saw. Keep an eye on your email and notifications for next steps.";
    case "app_rejected":
      return "Thanks for applying. It's not the outcome you hoped for, but every application is practice. There are more roles waiting for you on Hirely AI.";
    case "interview_due":
      return "Use the link from your invitation email, or open the job below to find it. Once the deadline passes, the screening can't be taken.";
    case "applicant":
      return "Their profile and resume are waiting in your applicant list.";
    case "screening_done":
      return "Their results and the AI evaluation are in your applicant list.";
    case "invite":
      return "Accept to see each other's posts and grow your network.";
    case "company_admin":
      return "You can now edit the page, post as the company and manage its jobs.";
    default:
      return null;
  }
}

const CTA: Partial<Record<NotificationType, string>> = {
  mention: "View the conversation",
  comment: "Reply",
  invite: "See invitation",
  applicant: "Review applicants",
  screening_done: "See results",
  interview_due: "Open the job",
  app_shortlisted: "View application",
  app_rejected: "Find more jobs",
  company_admin: "Open the page",
};

const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 32px"><tr><td style="background:#1c1c19;border-radius:999px">` +
  `<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:15px;font-weight:500;color:#ffffff;text-decoration:none">${esc(label)}</a>` +
  `</td></tr></table>`;

const quote = (text: string) =>
  `<div style="margin:0 0 28px;padding:14px 16px;background:#f7f7f4;border-left:3px solid #e4e4de;font-family:${SANS};font-size:15px;line-height:24px;color:#1c1c19">${esc(clip(text, 300))}</div>`;

const footer = (o: { label: string; unsub: string; settings: string }) =>
  `You're getting this because emails for <strong>${esc(o.label)}</strong> are on.<br>` +
  `<a href="${esc(o.unsub)}" style="color:${MUTED}">Turn these off</a> · <a href="${esc(o.settings)}" style="color:${MUTED}">Notification settings</a>`;

/** One notification, on its own. `unsub` turns off emails for its group. */
export function notificationEmail(n: MailItem, to: string, unsub: string) {
  const settings = abs("/settings/notifications");
  const group = groupOf(n.type);
  const target = n.type === "app_rejected" ? abs("/dashboard/jobs") : abs(n.link);
  const step = nextStep(n.type);
  const preview = hasPreview(n.type) && n.body ? n.body : null;
  const subject = subjectOf(n);
  const body =
    p(`${html(n)}.`.replace(/\.\.$/, "."), preview || step ? 20 : 28) +
    (preview ? quote(preview) : "") +
    (step ? p(esc(step)) : "") +
    button(target, CTA[n.type] ?? "Open Hirely AI");
  const text = [
    `${line(n)}`,
    preview ? `"${clip(preview, 300)}"` : null,
    step,
    `${CTA[n.type] ?? "Open Hirely AI"}: ${target}`,
    `—\nTurn off these emails: ${unsub}\nNotification settings: ${settings}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    subject,
    html: layout({
      art: artOf(n.type),
      heading: esc(headingOf(n)),
      body,
      to,
      reason: footer({ label: group.label, unsub, settings }),
    }),
    text,
  };
}

/** Short title above the sentence. */
function headingOf(n: MailItem) {
  switch (categoryOf(n.type)) {
    case "jobs":
      return n.type === "app_shortlisted"
        ? "You're shortlisted"
        : n.type === "interview_due"
          ? "Your screening closes soon"
          : n.type === "app_rejected"
            ? "An update on your application"
            : "Hiring update";
    case "network":
      return n.type === "company_admin" ? "You're a page admin" : "Your network";
    default:
      return n.type === "mention" ? "You were mentioned" : "New activity";
  }
}

const SECTION: Record<Category, string> = {
  jobs: "Jobs",
  network: "Your network",
  posts: "Posts and comments",
  tips: "Tips",
};
const ORDER: Category[] = ["jobs", "network", "posts"];
/** Items listed in one digest; the rest are a count and a link. */
export const DIGEST_MAX = 12;

/**
 * The unread-notifications digest (X and LinkedIn send the same kind of summary instead of one email per like).
 * Jobs first: an application update matters more than a reaction. `total` counts everything unread, `items` the newest.
 */
export function digestEmail(items: MailItem[], total: number, to: string, unsub: string, cadence: "daily" | "weekly") {
  const settings = abs("/settings/notifications");
  const all = abs("/dashboard/notifications");
  const shown = items.slice(0, DIGEST_MAX);
  const sections = ORDER.map((c) => [c, shown.filter((n) => categoryOf(n.type) === c)] as const).filter(
    ([, l]) => l.length,
  );
  const rows = sections
    .map(
      ([c, list]) =>
        p(
          SECTION[c],
          8,
          `font-size:12px;line-height:18px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${MUTED}`,
        ) +
        list
          .map(
            (n) =>
              `<div style="margin:0 0 14px;padding:0 0 14px;border-bottom:1px solid #efefea">` +
              `<a href="${esc(abs(n.link))}" style="font-family:${SANS};font-size:15px;line-height:22px;color:#1c1c19;text-decoration:none">${html(n)}</a>` +
              (hasPreview(n.type) && n.body
                ? `<div style="margin-top:4px;font-family:${SANS};font-size:13px;line-height:20px;color:${MUTED}">${esc(clip(n.body, 140))}</div>`
                : "") +
              `</div>`,
          )
          .join(""),
    )
    .join(`<div style="height:12px"></div>`);
  const more = total - shown.length;
  const subject =
    total === 1
      ? subjectOf(shown[0])
      : clip(`${line(shown[0])}, and ${total - 1} more update${total === 2 ? "" : "s"}`, 120);
  const heading = `You have ${total} unread notification${total === 1 ? "" : "s"}`;
  const text = [
    heading,
    ...shown.map((n) => `• ${line(n)}\n  ${abs(n.link)}`),
    more > 0 ? `…and ${more} more.` : null,
    `See all notifications: ${all}`,
    `—\nYou get this ${cadence} summary when you have unread notifications.\nStop these summaries: ${unsub}\nNotification settings: ${settings}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    subject,
    html: layout({
      art: "mcq",
      heading: esc(heading),
      body:
        p("Here's what happened while you were away.", 28, `color:${MUTED}`) +
        rows +
        (more > 0 ? p(`…and ${more} more.`, 24, `color:${MUTED}`) : `<div style="height:16px"></div>`) +
        button(all, "See all notifications") +
        p(`<a href="${esc(settings)}" style="${LINK}">Choose what you're emailed about</a>`, 28, "font-size:14px"),
      to,
      reason:
        `You get this ${cadence} summary when you have unread notifications on Hirely AI.<br>` +
        `<a href="${esc(unsub)}" style="color:${MUTED}">Stop these summaries</a> · <a href="${esc(settings)}" style="color:${MUTED}">Notification settings</a>`,
    }),
    text,
  };
}
