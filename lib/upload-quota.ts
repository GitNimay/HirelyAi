import { env } from "cloudflare:workers";
import { DAILY_UPLOAD_BYTES } from "./media";

/**
 * Adds `bytes` to the member's total for today unless that would pass DAILY_UPLOAD_BYTES. One statement, so parallel
 * uploads can't both squeeze under the cap. Counted before the upload: a failed one still uses up its share.
 */
export async function claimUploadBytes(userId: string, bytes: number) {
  const day = Math.floor(Date.now() / 86_400_000);
  const row = await env.DB.prepare(
    `INSERT INTO upload_usage (user_id, day, bytes) VALUES (?1, ?2, ?3)
     ON CONFLICT (user_id, day) DO UPDATE SET bytes = bytes + ?3 WHERE bytes + ?3 <= ?4
     RETURNING bytes`,
  )
    .bind(userId, day, bytes, DAILY_UPLOAD_BYTES)
    .first();
  return row !== null;
}
