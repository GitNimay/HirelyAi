/** Pure text helpers for notifications; no server imports so the client and the test can use them. */

export type NotificationType =
  | "like"
  | "repost"
  | "comment"
  | "thread"
  | "mention"
  | "post"
  | "follow"
  | "invite"
  | "accept"
  | "applicant"
  | "app_viewed"
  | "app_shortlisted"
  | "app_rejected"
  | "screening_done"
  | "interview_due"
  | "job"
  | "job_closed"
  | "company_admin"
  | "suggestion";

/** Every type, in the order settings and tests list them. */
export const TYPES: NotificationType[] = [
  "like",
  "repost",
  "comment",
  "thread",
  "mention",
  "post",
  "follow",
  "invite",
  "accept",
  "applicant",
  "app_viewed",
  "app_shortlisted",
  "app_rejected",
  "screening_done",
  "interview_due",
  "job",
  "job_closed",
  "company_admin",
  "suggestion",
];

/** Unread notifications in the dashboard's right-hand quick panel. */
export const QUICK_COUNT = 4;

export type Actor = { id: string; name: string; imageUrl: string | null };

/** "Ada", "Ada and Bo", "Ada, Bo and 3 others" (`shown` is the newest few, `count` everyone). */
export function who(shown: Pick<Actor, "name">[], count: number) {
  const [a, b] = shown.map((s) => s.name);
  if (count <= 1 || !b) return a ?? "Someone";
  if (count === 2) return `${a} and ${b}`;
  const rest = count - 2;
  return `${a}, ${b} and ${rest} other${rest === 1 ? "" : "s"}`;
}

/** Reminders from Hirely AI itself: the sentence stands alone, without the people in front. */
export const isSystem = (type: NotificationType) => type === "interview_due" || type === "suggestion";

/** Suggestions (lib/suggestions.ts): `body` holds which one, the text lives here so it can be reworded for everyone. */
export const SUGGESTION_TEXT: Record<string, string> = {
  headline: "Add a headline to your profile. It's the first thing recruiters and new connections see.",
  connect: "People you may know are on Hirely AI. Connect with a few to fill your feed with their posts and jobs.",
  first_post:
    "You haven't posted yet. Share what you're working on or looking for: your network sees it in their feed.",
  apply: "Open roles are waiting for you. Apply in one click with your profile.",
  companies: "Follow companies you'd like to work for to see their jobs and news first.",
};

/** What happened, without the people: "reacted to your post". `body` is the job title for job types, the page name for company_admin. */
export function verb(type: NotificationType, body: string | null) {
  switch (type) {
    case "like":
      return "reacted to your post";
    case "repost":
      return "reposted your post";
    case "comment":
      return "commented on your post";
    case "thread":
      return "also commented on a post you commented on";
    case "mention":
      return "mentioned you";
    case "post":
      return "shared a post";
    case "follow":
      return "started following you";
    case "invite":
      return "sent you a connection invitation";
    case "accept":
      return "accepted your connection invitation";
    case "applicant":
      return `applied to ${body}`;
    case "app_viewed":
      return `viewed your application to ${body}`;
    case "app_shortlisted":
      return `shortlisted your application to ${body}`;
    case "app_rejected":
      return `moved forward with other candidates for ${body}`;
    case "screening_done":
      return `finished the screening for ${body}`;
    case "interview_due":
      return `Your screening for ${body} closes within a day. Take it before the deadline.`;
    case "job":
      return `posted a job: ${body}`;
    case "job_closed":
      return `is no longer accepting applications for ${body}`;
    case "company_admin":
      return `made you an admin of ${body}`;
    case "suggestion":
      return SUGGESTION_TEXT[body ?? ""] ?? "Make the most of Hirely AI.";
  }
}

/** The whole line: "Ada and Bo reacted to your post", or a reminder's sentence on its own. */
export const sentence = (type: NotificationType, shown: Pick<Actor, "name">[], count: number, body: string | null) =>
  isSystem(type) ? verb(type, body) : `${who(shown, count)} ${verb(type, body)}`;

const POST_TYPES: NotificationType[] = ["like", "repost", "comment", "thread", "mention", "post"];

/** Notification types that carry a text preview under the sentence (job titles are already in it). */
export const hasPreview = (type: NotificationType) => POST_TYPES.includes(type);

/** "tips" (suggestions) have no tab of their own: they show under All. */
export type Category = "posts" | "network" | "jobs" | "tips";

export function categoryOf(type: NotificationType): Category {
  if (type === "suggestion") return "tips";
  if (POST_TYPES.includes(type)) return "posts";
  if (["follow", "invite", "accept", "company_admin"].includes(type)) return "network";
  return "jobs";
}
