import { env } from "cloudflare:workers";
import type { AppStatus } from "./job-fields";
import { mentionedHandles } from "./mentions";
import { announceRemoved, notifyUsers } from "./notifications";
import { sendTo } from "./realtime";

/**
 * Events that several places raise (a post and a comment both mention people; the applicant list, the status menu and
 * the AI interview report all move an application along). Each turns into notifications here, so the rules live once.
 */

const jobTitle = (id: string) => env.DB.prepare("SELECT title FROM jobs WHERE id = ?").bind(id).first<string>("title");
const snippet = (s: string) => s.slice(0, 140) || null;

/**
 * Tell the people @mentioned in `text` (other than the author). Returns who was told, so a comment's other notices can
 * skip them: one notification per person per comment, and a mention says more than "also commented".
 * Editing a post or comment calls this again; people already told are ignored (same actor on the same notification).
 */
export async function notifyMentions(actor: string, text: string, ref: string, link: string) {
  const handles = mentionedHandles(text);
  if (!handles.length) return [];
  const { results } = await env.DB.prepare(
    "SELECT id FROM users WHERE handle IN (SELECT value FROM json_each(?1)) AND id <> ?2",
  )
    .bind(JSON.stringify(handles), actor)
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  await notifyUsers(ids, { type: "mention", actor, ref, link, body: snippet(text) });
  return ids;
}

const STATUS_TYPES = ["app_viewed", "app_shortlisted", "app_rejected"] as const;

/**
 * The poster moved an application (status menu, or a decision on the AI interview report). The applicant's open tabs
 * update, an earlier status notice for this job that's no longer true goes away (a corrected misclick never lingers,
 * and its queued email is dropped since the row is gone), and the new status is announced.
 */
export async function applicationMoved(poster: string, jobId: string, applicantId: string, status: AppStatus) {
  sendTo(applicantId, { t: "app", jobId, applicantId, status });
  const type = status === "submitted" ? null : (`app_${status}` as const);
  const { results } = await env.DB.prepare(
    `DELETE FROM notifications WHERE user_id = ?1 AND ref_id = ?2 AND type IN (SELECT value FROM json_each(?3)) AND type IS NOT ?4
     RETURNING id, user_id`,
  )
    .bind(applicantId, jobId, JSON.stringify(STATUS_TYPES), type)
    .all<{ id: string; user_id: string }>();
  await announceRemoved(results).catch(() => {});
  if (type)
    await notifyUsers([applicantId], {
      type,
      actor: poster,
      ref: jobId,
      link: `/dashboard/jobs?tab=applied&id=${jobId}`,
      body: await jobTitle(jobId),
    });
}

/** A candidate finished the job's screening and it's graded (or grading failed): the poster can review it now. */
export async function screeningDone(jobId: string, applicantId: string) {
  const job = await env.DB.prepare("SELECT poster_id, title FROM jobs WHERE id = ?")
    .bind(jobId)
    .first<{ poster_id: string; title: string }>();
  if (job)
    await notifyUsers([job.poster_id], {
      type: "screening_done",
      actor: applicantId,
      ref: jobId,
      link: `/dashboard/jobs?tab=posted&id=${jobId}`,
      body: job.title,
    });
}

const DAY = 86_400_000;

/**
 * Cron: candidates who haven't taken a job's screening yet, with its deadline less than a day away, get one reminder
 * (in-app, and by email: it's time-sensitive). Not for people who applied in the last hour (they just got the invite)
 * or who were already turned down. Each application is reminded at most once (applications.reminded_at).
 */
export async function remindScreenings(now = Date.now()) {
  const { results } = await env.DB.prepare(
    `UPDATE applications SET reminded_at = ?1
     WHERE reminded_at IS NULL AND status <> 'rejected' AND created_at < ?1 - 3600000
       AND job_id IN (SELECT j.id FROM jobs j JOIN interviews i ON i.job_id = j.id
                      WHERE j.closed_at IS NULL AND i.deadline > ?1 AND i.deadline <= ?1 + ${DAY})
       AND NOT EXISTS (SELECT 1 FROM interview_sessions s WHERE s.job_id = applications.job_id
                       AND s.applicant_id = applications.applicant_id AND s.status IN ('live', 'processing', 'done', 'failed'))
     RETURNING job_id, applicant_id`,
  )
    .bind(now)
    .all<{ job_id: string; applicant_id: string }>();
  const byJob = new Map<string, string[]>();
  for (const r of results) byJob.set(r.job_id, [...(byJob.get(r.job_id) ?? []), r.applicant_id]);
  for (const [jobId, applicants] of byJob) {
    const job = await env.DB.prepare("SELECT poster_id, title FROM jobs WHERE id = ?")
      .bind(jobId)
      .first<{ poster_id: string; title: string }>();
    if (!job) continue;
    await notifyUsers(applicants, {
      type: "interview_due",
      actor: job.poster_id,
      ref: jobId,
      link: `/dashboard/jobs?tab=applied&id=${jobId}`,
      body: job.title,
    });
  }
  return results.length;
}

/** An owner made `userId` an admin of a company page. */
export async function madeAdmin(owner: string, userId: string, companyId: string) {
  const page = await env.DB.prepare("SELECT name, slug FROM companies WHERE id = ?")
    .bind(companyId)
    .first<{ name: string; slug: string }>();
  if (page)
    await notifyUsers([userId], {
      type: "company_admin",
      actor: owner,
      ref: companyId,
      link: `/company/${page.slug}`,
      body: page.name,
    });
}

/** They're no longer an admin (removed, or stepped down): the notice would point at powers they don't have. */
export async function adminRemoved(userId: string, companyId: string) {
  const { results } = await env.DB.prepare(
    "DELETE FROM notifications WHERE user_id = ? AND type = 'company_admin' AND ref_id = ? RETURNING id, user_id",
  )
    .bind(userId, companyId)
    .all<{ id: string; user_id: string }>();
  await announceRemoved(results);
}
