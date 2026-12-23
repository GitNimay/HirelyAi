import { auth } from "@clerk/nextjs/server";
import { env } from "cloudflare:workers";
import { MAX_RESUME_BYTES, RESUME_TYPE } from "@/lib/job-fields";
import {
  DAILY_UPLOAD_BYTES,
  isVideo,
  MAX_PARTS,
  maxBytes,
  MEDIA_TYPES,
  newKey,
  PART_BYTES,
  type Folder,
} from "@/lib/media";
import { MAX_PROFILE_IMAGE_BYTES, PROFILE_IMAGE_TYPES } from "@/lib/profile-fields";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** The signed-in member, or the response to refuse with. */
async function member() {
  const { userId } = await auth();
  if (!userId) return fail("Unauthorized", 401);
  if (!(await env.WRITE_LIMIT.limit({ key: userId })).success) return fail("Too many uploads", 429);
  return userId;
}

/** Whether `key` was issued to this member in one of `folders`. Older key shapes don't count: nothing here needs them. */
const issued = (key: string, userId: string, folders: Folder[]) =>
  folders.some((f) => key.startsWith(`${f}/${userId}/`));

/**
 * PUT raw file bytes, get back an R2 key to attach to a post (media) or a job application (PDF resume).
 * `?for=profile` / `?for=company`: an avatar, logo or cover. Stored under profiles/, apart from posts/ and resumes/, so replacing one can never delete post media.
 * `?key=&uploadId=&part=`: one part of a video started with POST.
 * ponytail: uploads start when a file is picked and the page DELETEs the ones it doesn't use, but a closed tab or a crash
 * can still leave one behind in R2. Add a cron sweep of keys no row points at if that adds up.
 */
export async function PUT(request: Request) {
  const userId = await member();
  if (userId instanceof Response) return userId;
  const query = new URL(request.url).searchParams;
  if (query.has("uploadId")) return putPart(request, userId, query);

  const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
  const size = Number(request.headers.get("Content-Length"));
  const ext = type === RESUME_TYPE ? "pdf" : MEDIA_TYPES[type];
  if (!ext)
    return Response.json({ error: "Only JPEG, PNG, WebP, GIF, MP4, WebM and PDF are supported" }, { status: 415 });
  const target = query.get("for");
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

async function putPart(request: Request, userId: string, query: URLSearchParams) {
  const key = query.get("key") ?? "";
  const part = Number(query.get("part"));
  const size = Number(request.headers.get("Content-Length"));
  if (!issued(key, userId, ["posts"]) || !Number.isInteger(part) || part < 1) return fail("Bad part", 400);
  // The part count and size together cap the finished file at MAX_VIDEO_BYTES
  if (!size || size > PART_BYTES || part > MAX_PARTS) return fail("File too large", 413);
  if (!request.body) return fail("Empty body", 400);
  if (!(await claimUploadBytes(userId, size))) return fail("Daily upload limit reached. Try again tomorrow.", 429);
  try {
    const { etag } = await env.MEDIA.resumeMultipartUpload(key, query.get("uploadId")!).uploadPart(part, request.body);
    return Response.json({ etag });
  } catch (e) {
    console.error("upload part failed", e);
    return fail("Upload failed", 502); // the browser retries these
  }
}

/** `{ type }` starts a video upload in parts; `{ key, uploadId, parts }` puts the finished parts together. */
export async function POST(request: Request) {
  const userId = await member();
  if (userId instanceof Response) return userId;
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (b.key === undefined) {
    const type = String(b.type);
    if (!MEDIA_TYPES[type] || !isVideo(type)) return fail("Only MP4 and WebM videos upload in parts", 415);
    const key = newKey("posts", userId, MEDIA_TYPES[type]);
    const { uploadId } = await env.MEDIA.createMultipartUpload(key, {
      httpMetadata: { contentType: type },
      customMetadata: { owner: userId },
    });
    return Response.json({ key, uploadId });
  }

  const key = String(b.key);
  const parts = (Array.isArray(b.parts) ? b.parts : []).map((p) => ({
    partNumber: Number(p?.partNumber),
    etag: String(p?.etag),
  }));
  if (!issued(key, userId, ["posts"]) || !parts.length || parts.length > MAX_PARTS) return fail("Bad upload", 400);
  try {
    await env.MEDIA.resumeMultipartUpload(key, String(b.uploadId)).complete(parts);
  } catch (e) {
    // A retry after the first answer got lost: the file is already there
    if (!(await env.MEDIA.head(key))) {
      console.error("upload complete failed", e);
      return fail("Upload failed", 502);
    }
  }
  return Response.json({ key });
}

/** Drop an upload that won't be used: `?key=` a stored file, plus `&uploadId=` one still going up. */
export async function DELETE(request: Request) {
  const userId = await member();
  if (userId instanceof Response) return userId;
  const query = new URL(request.url).searchParams;
  const key = query.get("key") ?? "";
  if (!issued(key, userId, ["posts", "profiles", "companies"])) return fail("Not found", 404);
  const uploadId = query.get("uploadId");
  if (uploadId) {
    await env.MEDIA.resumeMultipartUpload(key, uploadId)
      .abort()
      .catch(() => {}); // already finished or gone
    return new Response(null, { status: 204 });
  }
  // Never delete something on show, whatever the page thinks
  const used = await env.DB.prepare(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM posts WHERE author_id = ?1 AND instr(media, ?2))
        OR EXISTS (SELECT 1 FROM users WHERE id = ?1 AND (cover_key = ?2 OR image_url = '/api/media/' || ?2))
        OR EXISTS (SELECT 1 FROM companies WHERE logo_key = ?2 OR cover_key = ?2)`,
  )
    .bind(userId, key)
    .first();
  if (used) return fail("In use", 409);
  await env.MEDIA.delete(key);
  return new Response(null, { status: 204 });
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
