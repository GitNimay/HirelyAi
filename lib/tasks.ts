import { env } from "cloudflare:workers";
import type { Spec } from "./notifications";

/**
 * Background work, off the request path. Consumed in worker/index.ts; a throw retries the message with backoff
 * (wrangler.jsonc `queues`), and messages that keep failing land in the dead-letter queue.
 */
export type Task =
  | { t: "evaluate"; sessionId: string } // AI grading of a finished voice interview (Bedrock, can take a minute)
  | { t: "plan"; sessionId: string } // AI interview: resume → claims + interview plan, when they apply (Bedrock)
  | { t: "invite"; jobId: string; to: string; applicantId?: string } // interview invite (their own candidate ID + password) to a new applicant
  | { t: "notify"; to: string[]; spec: Spec } // write notifications and push them live
  | { t: "email"; id: string; at: number } // one notification by email, if it's still unread (`at`: the version queued)
  | { t: "digest"; userId: string; since: number }; // the unread-notifications digest (`since`: the previous one)

/** `delaySeconds`: hold the message this long first (Queues allows up to 12 hours). */
export const enqueue = (task: Task, delaySeconds?: number) =>
  env.TASKS.send(task, delaySeconds ? { contentType: "json", delaySeconds } : { contentType: "json" });
