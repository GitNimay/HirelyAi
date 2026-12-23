import { env } from "cloudflare:workers";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { GET as getJobExport } from "@/app/api/jobs/[id]/export/route";
import { GET as getMedia } from "@/app/api/media/[...key]/route";
import { GET as getResumePdf } from "@/app/api/resume/route";
import { DELETE as drop, POST as uploadParts, PUT as upload } from "@/app/api/uploads/route";
import { DAILY_UPLOAD_BYTES, MAX_PARTS, newKey, PART_BYTES } from "@/lib/media";
import { job, uid, user } from "./factories";
import { putMedia, rateLimit, signIn } from "./helpers";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));

const ORIGIN = "https://test.hire-excellence.local";

/** Calls the media route the way the router does: the path after /api/media/ split into segments. */
const media = (key: string, headers: HeadersInit = {}) =>
  getMedia(new Request(`${ORIGIN}/api/media/${key}`, { headers }), {
    params: Promise.resolve({ key: key.split("/") }),
  });

const put = (body: Uint8Array, type: string, query = "", length = body.byteLength) =>
  upload(
    new Request(`${ORIGIN}/api/uploads${query}`, {
      method: "PUT",
      body,
      headers: { "Content-Type": type, "Content-Length": String(length) },
      duplex: "half",
    } as RequestInit),
  );

/**
 * In workerd a request body carries its Content-Length, which R2 needs to stream it. Node's bodies don't, so for
 * upload tests the bytes are buffered before they reach the real local R2. Restored after the test.
 */
function bufferUploads() {
  const real = env.MEDIA;
  env.MEDIA = new Proxy(real, {
    get: (target, prop) =>
      prop === "put"
        ? async (key: string, body: ReadableStream, opts: R2PutOptions) =>
            target.put(key, await new Response(body).arrayBuffer(), opts)
        : prop === "resumeMultipartUpload"
          ? (key: string, id: string) => {
              const up = target.resumeMultipartUpload(key, id);
              return {
                uploadPart: async (n: number, body: ReadableStream) =>
                  up.uploadPart(n, await new Response(body).arrayBuffer()),
                complete: (parts: R2UploadedPart[]) => up.complete(parts),
                abort: () => up.abort(),
              };
            }
          : Reflect.get(target, prop),
  });
  onTestFinished(() => {
    env.MEDIA = real;
  });
}

describe("PUT /api/uploads", () => {
  it("refuses signed-out and rate-limited members", async () => {
    signIn(null);
    expect((await put(new Uint8Array(4), "image/png")).status).toBe(401);

    signIn(uid("user"));
    rateLimit("WRITE_LIMIT", false);
    expect((await put(new Uint8Array(4), "image/png")).status).toBe(429);
  });

  it.each([
    ["an unsupported type", "text/html", "", 415],
    ["a GIF as a profile picture", "image/gif", "?for=profile", 415],
    ["a missing size", "image/png", "", 413],
  ])("rejects %s", async (_, type, query, status) => {
    signIn(uid("user"));
    rateLimit("WRITE_LIMIT");
    const body = new Uint8Array(status === 413 ? 0 : 4);
    expect((await put(body, type, query)).status).toBe(status);
  });

  it("rejects a file over the size limit before reading it", async () => {
    signIn(uid("user"));
    rateLimit("WRITE_LIMIT");
    const res = await put(new Uint8Array(4), "application/pdf", "", 6 * 1024 * 1024);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "File too large (max 5 MB)" });
  });

  it.each([
    ["post media", "image/png", "", "posts"],
    ["a resume", "application/pdf", "", "resumes"],
    ["a profile picture", "image/webp", "?for=profile", "profiles"],
    ["a company logo", "image/jpeg", "?for=company", "companies"],
  ])("stores %s in its own folder, owned by the uploader", async (_, type, query, folder) => {
    const me = uid("user");
    signIn(me);
    rateLimit("WRITE_LIMIT");
    bufferUploads();
    const res = await put(new TextEncoder().encode("hello"), `${type}; charset=binary`, query);

    expect(res.status).toBe(200);
    const { key } = (await res.json()) as { key: string };
    expect(key.startsWith(`${folder}/${me}/`)).toBe(true);
    const stored = await env.MEDIA.get(key);
    expect(stored?.customMetadata).toEqual({ owner: me });
    expect(stored?.httpMetadata?.contentType).toBe(type);
    expect(await stored?.text()).toBe("hello");
  });
});

describe("videos in parts", () => {
  const post = (body: unknown) =>
    uploadParts(new Request(`${ORIGIN}/api/uploads`, { method: "POST", body: JSON.stringify(body) }));
  type Open = { key: string; uploadId: string };
  const start = async () => (await (await post({ type: "video/mp4" })).json()) as Open;
  const part = (o: Open, n: number, body: Uint8Array, length?: number) =>
    put(body, "video/mp4", `?${new URLSearchParams({ ...o, part: String(n) })}`, length);

  function ready() {
    const me = uid("user");
    signIn(me);
    rateLimit("WRITE_LIMIT");
    bufferUploads();
    return me;
  }

  it("puts parts together in order, whatever order they arrive in", async () => {
    const me = ready();
    const open = await start();
    expect(open.key).toMatch(new RegExp(`^posts/${me}/[0-9a-f-]+\\.mp4$`));
    const parts = [];
    for (const [n, bytes] of [
      [2, new Uint8Array(10).fill(2)],
      [1, new Uint8Array(PART_BYTES).fill(1)],
    ] as const) {
      const res = await part(open, n, bytes);
      expect(res.status).toBe(200);
      parts.push({ partNumber: n, ...((await res.json()) as { etag: string }) });
    }
    parts.sort((a, b) => a.partNumber - b.partNumber);
    expect((await post({ ...open, parts })).status).toBe(200);

    const stored = await env.MEDIA.head(open.key);
    expect(stored).toMatchObject({
      size: PART_BYTES + 10,
      httpMetadata: { contentType: "video/mp4" },
      customMetadata: { owner: me },
    });
    // The answer got lost and the browser asks again: still a success
    expect(await (await post({ ...open, parts })).json()).toEqual({ key: open.key });
    const used = await env.DB.prepare("SELECT bytes FROM upload_usage WHERE user_id = ?").bind(me).first("bytes");
    expect(used).toBe(PART_BYTES + 10);
  });

  it("only starts for videos, and only for signed-in members", async () => {
    signIn(null);
    expect((await post({ type: "video/mp4" })).status).toBe(401);
    ready();
    expect((await post({ type: "image/png" })).status).toBe(415);
    expect((await post({ type: "toString" })).status).toBe(415);
  });

  it("caps the size of a part and how many there are", async () => {
    ready();
    const open = await start();
    expect((await part(open, 1, new Uint8Array(1), PART_BYTES + 1)).status).toBe(413);
    expect((await part(open, MAX_PARTS + 1, new Uint8Array(1))).status).toBe(413);
    expect((await part(open, 0, new Uint8Array(1))).status).toBe(400);
  });

  it("keeps members out of each other's uploads", async () => {
    ready();
    const open = await start();
    ready();
    expect((await part(open, 1, new Uint8Array(1))).status).toBe(400);
    expect((await post({ ...open, parts: [{ partNumber: 1, etag: "x" }] })).status).toBe(400);
    expect((await dropKey(open.key, open.uploadId)).status).toBe(404);
  });

  it("forgets the parts of a canceled upload", async () => {
    ready();
    const open = await start();
    expect((await dropKey(open.key, open.uploadId)).status).toBe(204);
    expect((await part(open, 1, new Uint8Array(1))).status).toBe(502);
  });
});

const dropKey = (key: string, uploadId?: string) =>
  drop(
    new Request(`${ORIGIN}/api/uploads?${new URLSearchParams({ key, ...(uploadId ? { uploadId } : {}) })}`, {
      method: "DELETE",
    }),
  );

describe("DELETE /api/uploads", () => {
  it("deletes the member's own unused file, and nobody else's", async () => {
    const [me, other] = [uid("user"), uid("user")];
    const [mine, theirs] = [newKey("posts", me, "png"), newKey("posts", other, "png")];
    await putMedia(mine, me);
    await putMedia(theirs, other);
    signIn(me);
    rateLimit("WRITE_LIMIT");
    expect((await dropKey(mine)).status).toBe(204);
    expect(await env.MEDIA.head(mine)).toBeNull();
    expect((await dropKey(theirs)).status).toBe(404);
    expect(await env.MEDIA.head(theirs)).not.toBeNull();
  });

  it("keeps files that are on show, and resumes", async () => {
    const me = await user();
    const [photo, cover, avatar] = [
      newKey("posts", me, "png"),
      newKey("profiles", me, "jpg"),
      newKey("profiles", me, "jpg"),
    ];
    for (const k of [photo, cover, avatar]) await putMedia(k, me);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO posts (id, author_id, body, media, created_at) VALUES (?, ?, '', ?, 0)").bind(
        uid("post"),
        me,
        JSON.stringify([{ key: photo, type: "image/png" }]),
      ),
      env.DB.prepare("UPDATE users SET cover_key = ?, image_url = ? WHERE id = ?").bind(
        cover,
        `/api/media/${avatar}`,
        me,
      ),
    ]);
    signIn(me);
    rateLimit("WRITE_LIMIT");
    for (const k of [photo, cover, avatar]) {
      expect((await dropKey(k)).status).toBe(409);
      expect(await env.MEDIA.head(k)).not.toBeNull();
    }
    expect((await dropKey(newKey("resumes", me, "pdf"))).status).toBe(404);
  });
});

describe("GET /api/media", () => {
  it("is for signed-in members only", async () => {
    signIn(null);
    expect((await media("posts/u/a.png")).status).toBe(401);
  });

  it("serves post media with locked-down headers", async () => {
    const owner = uid("user");
    const key = newKey("posts", owner, "png");
    await putMedia(key, owner, "png-bytes");
    signIn(uid("user"));

    const res = await media(key);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("png-bytes");
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/png",
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "accept-ranges": "bytes",
    });
  });

  it("answers 404 for a missing object and a malformed escape", async () => {
    signIn(uid("user"));
    expect((await media("posts/u/missing.png")).status).toBe(404);
    expect((await media("posts/u/%E0%A4%A.png")).status).toBe(404);
  });

  it("supports range requests so videos can seek", async () => {
    const owner = uid("user");
    const key = newKey("posts", owner, "mp4");
    await putMedia(key, owner, "0123456789", "video/mp4");
    signIn(owner);

    const res = await media(key, { Range: "bytes=2-5" });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await res.text()).toBe("2345");
  });

  it("answers 304 when the browser's copy is current", async () => {
    const owner = uid("user");
    const key = newKey("posts", owner, "png");
    await putMedia(key, owner);
    signIn(owner);
    const etag = (await media(key)).headers.get("etag")!;
    expect((await media(key, { "If-None-Match": etag })).status).toBe(304);
  });

  describe("resumes", () => {
    async function appliedWithResume() {
      const [applicant, poster] = [await user(), await user()];
      const key = newKey("resumes", applicant, "pdf");
      await putMedia(key, applicant, "%PDF-1.7", "application/pdf");
      const j = await job(poster);
      await env.DB.prepare(
        "INSERT INTO applications (job_id, applicant_id, email, resume_key, created_at, updated_at) VALUES (?, ?, 'a@b.test', ?, 0, 0)",
      )
        .bind(j, applicant, key)
        .run();
      return { applicant, poster, key };
    }

    it("lets the applicant and the poster of a job they applied to download it, as an attachment", async () => {
      const { applicant, poster, key } = await appliedWithResume();
      for (const who of [applicant, poster]) {
        signIn(who);
        const res = await media(key);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-disposition")).toBe('attachment; filename="resume.pdf"');
        expect(res.headers.get("cache-control")).toBe("private, no-cache");
      }
    });

    it("hides it from everyone else, as if it didn't exist", async () => {
      const { key } = await appliedWithResume();
      signIn(await user());
      expect((await media(key)).status).toBe(404);
    });

    it("treats any PDF as private, even outside resumes/", async () => {
      const owner = uid("user");
      const key = `${owner}/legacy.pdf`;
      await putMedia(key, owner, "%PDF", "application/pdf");
      signIn(uid("user"));
      expect((await media(key)).status).toBe(404);
    });
  });
});

describe("PUT /api/uploads: daily quota", () => {
  const usage = (userId: string) =>
    env.DB.prepare("SELECT bytes FROM upload_usage WHERE user_id = ?").bind(userId).first<{ bytes: number }>();

  it("counts each upload's bytes against the member's day", async () => {
    const me = uid("user");
    signIn(me);
    rateLimit("WRITE_LIMIT");
    bufferUploads();
    expect((await put(new Uint8Array(5), "image/png")).status).toBe(200);
    expect((await put(new Uint8Array(7), "image/png")).status).toBe(200);
    expect(await usage(me)).toEqual({ bytes: 12 });
  });

  it("refuses an upload that would pass the daily cap, without storing or counting it", async () => {
    const me = uid("user");
    const day = Math.floor(Date.now() / 86_400_000);
    await env.DB.prepare("INSERT INTO upload_usage (user_id, day, bytes) VALUES (?, ?, ?)")
      .bind(me, day, DAILY_UPLOAD_BYTES - 4)
      .run();
    signIn(me);
    rateLimit("WRITE_LIMIT");
    bufferUploads();

    const res = await put(new Uint8Array(5), "image/png");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Daily upload limit reached. Try again tomorrow." });
    expect(await usage(me)).toEqual({ bytes: DAILY_UPLOAD_BYTES - 4 });
    expect((await env.MEDIA.list({ prefix: `posts/${me}/` })).objects).toHaveLength(0);

    // What still fits goes through
    expect((await put(new Uint8Array(4), "image/png")).status).toBe(200);
    expect(await usage(me)).toEqual({ bytes: DAILY_UPLOAD_BYTES });
  });

  it("keeps each member's quota separate", async () => {
    const [full, other] = [uid("user"), uid("user")];
    const day = Math.floor(Date.now() / 86_400_000);
    await env.DB.prepare("INSERT INTO upload_usage (user_id, day, bytes) VALUES (?, ?, ?)")
      .bind(full, day, DAILY_UPLOAD_BYTES)
      .run();
    signIn(other);
    rateLimit("WRITE_LIMIT");
    bufferUploads();
    expect((await put(new Uint8Array(4), "image/png")).status).toBe(200);
  });
});

describe("GET /api/resume", () => {
  it("needs a signed-in member with a resume", async () => {
    signIn(null);
    expect((await getResumePdf()).status).toBe(401);
    signIn(await user());
    rateLimit("WRITE_LIMIT");
    expect((await getResumePdf()).status).toBe(404);
  });

  it("refuses a rate-limited member", async () => {
    signIn(await user());
    rateLimit("WRITE_LIMIT", false);
    expect((await getResumePdf()).status).toBe(429);
  });
});

describe("GET /api/jobs/:id/export", () => {
  const exportJob = (id: string, format: string) =>
    getJobExport(new Request(`${ORIGIN}/api/jobs/${id}/export?format=${format}`), {
      params: Promise.resolve({ id }),
    });

  it("is for signed-in members, in a known format", async () => {
    signIn(null);
    expect((await exportJob("j", "csv")).status).toBe(401);
    signIn(await user());
    rateLimit("WRITE_LIMIT");
    expect((await exportJob("j", "xlsx")).status).toBe(400);
    expect((await exportJob("j", "toString")).status).toBe(400);
  });

  it("refuses a rate-limited member before building anything", async () => {
    const poster = await user();
    const j = await job(poster);
    signIn(poster);
    rateLimit("WRITE_LIMIT", false);
    expect((await exportJob(j, "pdf")).status).toBe(429);
  });

  it("hides another poster's applicants", async () => {
    const j = await job(await user());
    signIn(await user());
    rateLimit("WRITE_LIMIT");
    expect((await exportJob(j, "csv")).status).toBe(404);
  });
});
