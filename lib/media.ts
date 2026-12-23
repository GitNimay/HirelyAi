/** Upload rules shared by the composer (UX) and the server (enforcement). */
// Null prototype: a Content-Type like "toString" or "__proto__" must not find an inherited member
export const MEDIA_TYPES: Record<string, string> = Object.assign(Object.create(null), {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
});
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 95 * 1024 * 1024;
/** Videos go up in parts of this size, several at once. R2 wants every part but the last to be equal and at least 5 MiB. */
export const PART_BYTES = 5 * 1024 * 1024;
export const MAX_PARTS = MAX_VIDEO_BYTES / PART_BYTES;
/** What the picker accepts: bigger than what we store, because the browser shrinks files before sending them. */
export const MAX_PICK_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_PICK_VIDEO_BYTES = 512 * 1024 * 1024; // same as X
/** Per member per UTC day, across every kind of upload (app/api/uploads/route.ts). About ten full-size videos. */
export const DAILY_UPLOAD_BYTES = 1024 * 1024 * 1024;
export const MAX_IMAGES = 4;
export const MAX_POST_CHARS = 3000;
export const MAX_COMMENT_CHARS = 1250;
export const MAX_ALT_CHARS = 1000; // image descriptions for screen readers, same cap as X

export const isVideo = (type: string) => type.startsWith("video/");
export const maxBytes = (type: string) => (isVideo(type) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES);
/** GIFs are sent as they are (re-encoding would lose the animation), so they get no head start. */
export const maxPickBytes = (type: string) =>
  isVideo(type) ? MAX_PICK_VIDEO_BYTES : type === "image/gif" ? MAX_IMAGE_BYTES : MAX_PICK_IMAGE_BYTES;

/** Longest side of a stored post photo, like X's large size. */
export const MAX_IMAGE_SIDE = 2048;
/** X's own recipe: 720p, 30 fps. The bitrate is for a full 1280x720 frame; smaller frames get their share. */
const VIDEO = { side: 720, fps: 30, bitrate: 2_500_000, floor: 400_000, audio: 192_000 };

/**
 * How to re-encode a video, or null to send it as it is: already about as small as we'd make it, or so long that
 * fitting it under MAX_VIDEO_BYTES would ruin it. `width` or `height` is the short side, set only to shrink.
 */
export function planVideo(v: { bytes: number; seconds: number; width: number; height: number; fps: number }) {
  if (!(v.seconds > 0 && v.width > 0 && v.height > 0)) return null;
  const scale = Math.min(1, VIDEO.side / Math.min(v.width, v.height));
  const share = (v.width * v.height * scale * scale) / (1280 * 720);
  const wanted = Math.max(VIDEO.floor, Math.round(VIDEO.bitrate * share));
  const room = Math.floor((MAX_VIDEO_BYTES * 8 * 0.9) / v.seconds) - VIDEO.audio;
  const bitrate = Math.min(wanted, room);
  // Re-encoding costs quality and time, so it has to at least cut the file by a third
  if (bitrate < VIDEO.floor || (v.bytes * 8) / v.seconds < (bitrate + VIDEO.audio) * 1.5) return null;
  const size =
    scale === 1 ? {} : v.width < v.height ? { width: VIDEO.side } : ({ height: VIDEO.side } as { height: number });
  return { bitrate, ...size, ...(v.fps > VIDEO.fps * 1.1 ? { frameRate: VIDEO.fps } : {}) };
}

/**
 * Cuts a video into upload parts while it is still being encoded. Everything is written in order except the MP4's
 * index, which lands at the front at the very end, so part 1 is held back until `end()`.
 */
export function partBuffer(emit: (part: number, bytes: Uint8Array<ArrayBuffer>) => void) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let next = 1; // index of the next part to emit; 0 waits for the end
  let size = 0;
  return {
    write(data: Uint8Array, position: number) {
      for (let i = 0; i < data.length;) {
        const p = Math.floor((position + i) / PART_BYTES);
        const at = (position + i) % PART_BYTES;
        if (p >= MAX_PARTS) throw new Error("Video too large");
        if (p > 0 && p < next) throw new Error("That part was already sent");
        const chunk = data.subarray(i, i + PART_BYTES - at);
        (parts[p] ??= new Uint8Array(PART_BYTES)).set(chunk, at);
        i += chunk.length;
      }
      size = Math.max(size, position + data.length);
      for (; (next + 1) * PART_BYTES <= size; next++) {
        emit(next + 1, parts[next]);
        delete parts[next]; // free it as soon as it's on its way
      }
    },
    /** The whole file if it fits in one part; otherwise emits what's left and returns null. */
    end() {
      if (size <= PART_BYTES) return parts[0]?.subarray(0, size) ?? new Uint8Array();
      if (size > next * PART_BYTES) emit(next + 1, parts[next].subarray(0, size - next * PART_BYTES));
      emit(1, parts[0]);
      return null;
    },
  };
}

/** R2 layout: `<folder>/<userId>/<uuid>.<ext>`, one top-level folder per kind of file. */
export type Folder = "posts" | "profiles" | "resumes" | "companies";
export const newKey = (folder: Folder, userId: string, ext: string) =>
  `${folder}/${userId}/${crypto.randomUUID()}.${ext}`;

// ponytail: keys uploaded before folders are `<userId>/<uuid>.<ext>` (profile images `<userId>/pf-…`). They are still
// accepted as post media / resumes so older posts stay editable; drop the legacy branch after moving those objects.
const legacy = (key: string, userId: string) => key.startsWith(`${userId}/`) && !key.startsWith(`${userId}/pf-`);

/** Whether `key` is `userId`'s file in `folder`. The server still checks the object's owner metadata. */
export const inFolder = (key: string, folder: Folder, userId: string) =>
  key.startsWith(`${folder}/${userId}/`) || ((folder === "posts" || folder === "resumes") && legacy(key, userId));

/** Who uploaded `key`, from its path. */
export const keyOwner = (key: string) => {
  const parts = key.split("/");
  return parts.length === 3 ? parts[1] : parts[0];
};
