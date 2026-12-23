import { motionValue } from "motion/react";
import { isVideo, MAX_IMAGE_SIDE, maxBytes, partBuffer, PART_BYTES } from "@/lib/media";

/**
 * Uploads, the way X does them: they start the moment a file is picked (not when the post is sent), files are shrunk on
 * the device first, videos go up in parallel parts while they are still being encoded, and dropped connections pick up
 * where they left off. Browser only.
 */

const LANES = 4; // requests at once, across all uploads
const TRIES = 5;
const STALL_MS = 30_000;

let free = LANES;
const waiting: (() => void)[] = [];
async function lane<T>(run: () => Promise<T>): Promise<T> {
  if (free > 0) free--;
  else await new Promise<void>((r) => waiting.push(r));
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else free++;
  }
}

/** Waits `ms`, and until the device is back online. Rejects on abort. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    setTimeout(() => {
      if (navigator.onLine) resolve();
      else addEventListener("online", () => resolve(), { once: true });
    }, ms);
  });

type Reply = { key: string; uploadId: string; etag: string; error?: string };
type Send = { method: string; url: string; body: Blob | string; signal: AbortSignal; onSent?: (bytes: number) => void };

/** One request. XHR because fetch still can't report upload progress. Status 0: the connection failed or stalled. */
const once = ({ method, url, body, signal, onSent }: Send) =>
  new Promise<{ status: number; json: Partial<Reply> }>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    let timer = setTimeout(abort, STALL_MS);
    xhr.open(method, url);
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", typeof body === "string" ? "application/json" : body.type);
    xhr.upload.onprogress = (e) => {
      clearTimeout(timer);
      timer = setTimeout(abort, STALL_MS);
      onSent?.(e.loaded);
    };
    xhr.onloadend = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason);
      else resolve({ status: xhr.status, json: xhr.response ?? {} });
    };
    signal.addEventListener("abort", abort);
    xhr.send(body);
  });

/** A request that survives flaky connections: network errors and 5xx are retried with backoff. */
async function send(req: Send): Promise<Reply> {
  for (let n = 1; ; n++) {
    const { status, json } = await once(req);
    if (status >= 200 && status < 300) return json as Reply;
    const retry = status === 0 || status === 401 || status === 408 || status >= 500;
    if (!retry || n === TRIES)
      throw new Error(json.error ?? (status ? "Upload failed" : "Upload failed. Check your connection."));
    req.onSent?.(0);
    await pause(400 * 2 ** (n - 1), req.signal);
    // Session cookies last a minute and a background tab may be late refreshing its own
    if (status === 401) await clerk()?.session?.getToken({ skipCache: true });
  }
}
const clerk = () =>
  (window as { Clerk?: { session?: { getToken: (o: { skipCache: boolean }) => Promise<unknown> } } }).Clerk;

type Report = (fraction: number) => void;

const sendWhole = (blob: Blob, query: string, signal: AbortSignal, report: Report) =>
  lane(() =>
    send({
      method: "PUT",
      url: `/api/uploads${query}`,
      body: blob,
      signal,
      onSent: (n) => report(Math.min(1, n / blob.size)),
    }),
  ).then((r) => r.key);

/** An upload in parallel parts. Nothing is sent until the first `push`. */
function partUpload(type: string, canceled: AbortSignal, onSent: (total: number) => void) {
  const dropped = new AbortController();
  const signal = AbortSignal.any([canceled, dropped.signal]);
  let open: Promise<Reply> | undefined;
  const sent: number[] = [];
  const parts: Promise<{ partNumber: number; etag: string }>[] = [];
  const where = (r: Reply) => `/api/uploads?${new URLSearchParams({ key: r.key, uploadId: r.uploadId })}`;
  const post = (body: unknown) => send({ method: "POST", url: "/api/uploads", body: JSON.stringify(body), signal });
  return {
    push(partNumber: number, bytes: Blob) {
      const opened = (open ??= post({ type }));
      const body = new Blob([bytes], { type });
      const part = lane(async () => {
        const at = where(await opened);
        const { etag } = await send({
          method: "PUT",
          url: `${at}&part=${partNumber}`,
          body,
          signal,
          onSent: (n) => {
            sent[partNumber] = Math.min(n, body.size);
            onSent(sent.reduce((a, b) => a + b, 0));
          },
        });
        return { partNumber, etag };
      });
      part.catch(() => {}); // reported by finish()
      parts.push(part);
    },
    async finish() {
      const done = await Promise.all(parts);
      const { key, uploadId } = await open!;
      return (await post({ key, uploadId, parts: done.sort((a, b) => a.partNumber - b.partNumber) })).key;
    },
    /** Stop, and tell R2 to forget the parts it has. */
    drop() {
      dropped.abort();
      open?.then((r) => fetch(where(r), { method: "DELETE", keepalive: true })).catch(() => {});
    },
  };
}

const tooBig = (type: string) => new Error(`File too large (max ${maxBytes(type) / 1024 / 1024} MB)`);

async function sendVideo(file: Blob, signal: AbortSignal, report: Report): Promise<string> {
  // Encoding and sending overlap, so each is half of the bar
  let encoded = 0;
  let made = 0;
  let sent = 0;
  const tick = () => report((encoded + (made && encoded * Math.min(1, sent / made))) / 2);
  const small = partUpload("video/mp4", signal, (n) => ((sent = n), tick()));
  const buffer = partBuffer((n, bytes) => small.push(n, new Blob([bytes])));
  let shrunk = false;
  try {
    const { shrinkVideo } = await import("./shrink-video");
    shrunk = await shrinkVideo(
      file,
      signal,
      (data, position) => {
        buffer.write(data, position);
        made = Math.max(made, position + data.length);
      },
      (p) => ((encoded = p), tick()),
    );
  } catch (e) {
    small.drop();
    signal.throwIfAborted();
    console.warn("Couldn't shrink the video, sending the original", e);
  }
  if (shrunk) {
    encoded = 1;
    const whole = buffer.end();
    if (whole)
      return sendWhole(new Blob([whole], { type: "video/mp4" }), "", signal, (p) => ((sent = p * made), tick()));
    return finish(small);
  }
  if (file.size > maxBytes(file.type)) throw tooBig(file.type);
  if (file.size <= PART_BYTES) return sendWhole(file, "", signal, report);
  const original = partUpload(file.type, signal, (n) => report(n / file.size));
  for (let i = 0; i * PART_BYTES < file.size; i++)
    original.push(i + 1, file.slice(i * PART_BYTES, (i + 1) * PART_BYTES));
  return finish(original);
}

const finish = (up: ReturnType<typeof partUpload>) =>
  up.finish().catch((e) => {
    up.drop();
    throw e;
  });

/**
 * A photo at most MAX_IMAGE_SIDE on its longest side, as WebP (or its own format where the browser can't write
 * WebP). Also drops the metadata, which can say where it was taken. The original when that isn't smaller, and for
 * anything animated.
 */
async function shrinkImage(file: Blob): Promise<Blob> {
  if (file.type === "image/gif") return file;
  // Animated WebP and PNG say so near the start of the file; a canvas would keep only the first frame
  if (file.type !== "image/jpeg" && /ANIM|acTL/.test(await file.slice(0, 65_536).text())) return file;
  const bmp = await createImageBitmap(file); // applies EXIF orientation
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.82));
  let out = await encode("image/webp");
  // A browser that can't write WebP answers with a PNG
  if (out?.type !== "image/webp") out = file.type === "image/jpeg" ? await encode("image/jpeg") : out;
  return out && out.size < file.size ? out : file;
}

async function sendImage(file: Blob, signal: AbortSignal, report: Report) {
  const blob = await shrinkImage(file).catch(() => file);
  if (blob.size > maxBytes(blob.type)) throw tooBig(blob.type);
  return sendWhole(blob, "", signal, report);
}

/** One file on its way to storage, started as soon as this is created. `progress` runs 0 to 1. */
export class Upload {
  /** Object URL for a preview. Freed by `release` / `cancel`. */
  readonly url: string;
  readonly progress = motionValue(0);
  status: "busy" | "done" | "failed" = "busy";
  error = "";
  private stop = new AbortController();
  private result!: Promise<string>;
  private watchers = new Set<() => void>();

  /** `kind` "profile" / "company": an image already cropped to size, sent as it is. */
  constructor(
    private file: Blob,
    private kind: "post" | "profile" | "company" = "post",
  ) {
    this.url = URL.createObjectURL(file);
    this.retry();
  }

  retry = () => {
    const { file, kind } = this;
    const { signal } = this.stop;
    this.progress.set(0);
    this.set("busy");
    // Never backwards: a retried part or a growing estimate would make the bar jump
    const report = (p: number) => this.progress.set(Math.max(this.progress.get(), p));
    this.result =
      kind !== "post"
        ? sendWhole(file, `?for=${kind}`, signal, report)
        : isVideo(file.type)
          ? sendVideo(file, signal, report)
          : sendImage(file, signal, report);
    this.result.then(
      () => (this.progress.set(1), this.set("done")),
      (e) => signal.aborted || this.set("failed", e instanceof Error ? e.message : "Upload failed"),
    );
  };

  /** The stored file's key, once it's up. Tries again first if the last attempt failed. */
  key(): Promise<string> {
    if (this.status === "failed") this.retry();
    return this.result;
  }

  /** Stop, and delete whatever was already stored. */
  cancel() {
    this.stop.abort();
    this.release();
    this.result
      .then((key) => fetch(`/api/uploads?${new URLSearchParams({ key })}`, { method: "DELETE", keepalive: true }))
      .catch(() => {});
  }

  release = () => URL.revokeObjectURL(this.url);

  subscribe = (fn: () => void) => {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  };

  private set(status: Upload["status"], error = "") {
    this.status = status;
    this.error = error;
    this.watchers.forEach((fn) => fn());
  }
}
