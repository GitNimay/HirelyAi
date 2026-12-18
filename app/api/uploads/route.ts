import { auth } from "@clerk/nextjs/server";
import { env } from "cloudflare:workers";
import { MAX_RESUME_BYTES, RESUME_TYPE } from "@/lib/job-fields";
import { DAILY_UPLOAD_BYTES, maxBytes, MEDIA_TYPES, newKey } from "@/lib/media";
import { MAX_PROFILE_IMAGE_BYTES, PROFILE_IMAGE_TYPES } from "@/lib/profile-fields";

/**
 * PUT raw file bytes, get back an R2 key to attach to a post (media) or a job application (PDF resume).
 * `?for=profile` / `?for=company`: an avatar, logo or cover. Stored under profiles/, apart from posts/ and resumes/, so replacing one can never delete post media.
 * ponytail: objects uploaded but never attached to a post stay in R2. Add an R2 lifecycle rule or a cron sweep if that adds up.
 */
export async function PUT(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await env.WRITE_LIMIT.limit({ key: userId })).success)
    return Response.json({ error: "Too many uploads" }, { status: 429 });

  const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
  const size = Number(request.headers.get("Content-Length"));
  const ext = type === RESUME_TYPE ? "pdf" : MEDIA_TYPES[type];
  if (!ext)
    return Response.json({ error: "Only JPEG, PNG, WebP, GIF, MP4, WebM and PDF are supported" }, { status: 415 });
  const target = new URL(request.url).searchParams.get("for");
  const profile = target === "profile" || target === "company"; // company logos and covers follow the profile image rules
  if (profile && !PROFILE_IMAGE_TYPES.includes(type))
    return Response.json({ error: "Profile images must be JPEG, PNG or WebP" }, { status: 415 });
  const max = profile ? MAX_PROFILE_IMAGE_BYTES : type === RESUME_TYPE ? MAX_RESUME_BYTES : maxBytes(type);
  if (!size || size > max)
    return Response.json({ error: `File too large (max ${max / 1024 / 1024} MB)` }, { status: 413 });
  if (!request.body) return Response.json({ error: "Empty body" }, { status: 400 });
  if (!(await claimUploadBytes(userId, size)))
    return Response.json({ error: "Daily upload limit reached. Try again tomorrow." }, { status: 429 });

  const key = newKey(
    target === "company" ? "companies" : profile ? "profiles" : type === RESUME_TYPE ? "resumes" : "posts",
    userId,
    ext,
  );
  // Stream straight into R2. The runtime rejects bodies longer than the declared Content-Length.
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: type }, customMetadata: { owner: userId } });
  return Response.json({ key, type });
}

/**
 * Adds `bytes` to the member's total for today unless that would pass DAILY_UPLOAD_BYTES. One statement, so parallel
 * uploads can't both squeeze under the cap. Counted before the upload: a failed one still uses up its share.
 */
async function claimUploadBytes(userId: string, bytes: number) {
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
