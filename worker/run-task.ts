import { planSession } from "../lib/ai-interview/session";
import { deliverNotifications, sendDigest, sendNotificationEmail } from "../lib/notifications";
import { evaluate, sendInvite } from "../lib/screening/interview";
import type { Task } from "../lib/tasks";

// The queue consumer's dispatch, on its own so tests drive exactly what production runs (worker/index.ts imports the
// whole app router).

/** Retries only transient failures; `attempts` starts at 1. The last tries of a grading store "failed" instead of throwing. */
export async function runTask(task: Task, attempts: number) {
  switch (task.t) {
    case "evaluate":
      return evaluate(task.sessionId, attempts >= 4);
    case "plan":
      return planSession(task.sessionId, attempts >= 4);
    case "invite":
      return sendInvite(task.jobId, task.to, task.applicantId);
    case "notify":
      return deliverNotifications(task.to, task.spec);
    case "email":
      return sendNotificationEmail(task.id, task.at);
    case "digest":
      return sendDigest(task.userId, task.since);
  }
}
