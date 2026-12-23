import { describe, expect, it } from "vitest";
import { inFolder, keyOwner, MAX_PARTS, MAX_VIDEO_BYTES, newKey, partBuffer, PART_BYTES, planVideo } from "./media";

describe("media keys", () => {
  it("are folder/owner/uuid.ext and remember their owner", () => {
    const k = newKey("profiles", "user_1", "jpg");
    expect(k).toMatch(/^profiles\/user_1\/[0-9a-f-]{36}\.jpg$/);
    expect(keyOwner(k)).toBe("user_1");
    expect(inFolder(k, "profiles", "user_1")).toBe(true);
  });

  it("never qualify for another folder or another member", () => {
    expect(inFolder(newKey("profiles", "user_1", "jpg"), "posts", "user_1")).toBe(false);
    expect(inFolder(newKey("posts", "user_1", "png"), "posts", "user_2")).toBe(false);
    expect(inFolder("posts/user_1x/a.png", "posts", "user_1")).toBe(false);
  });

  it("accept pre-folder keys as post media and resumes, never as profile images", () => {
    expect(inFolder("user_1/a.png", "posts", "user_1")).toBe(true);
    expect(inFolder("user_1/a.pdf", "resumes", "user_1")).toBe(true);
    expect(inFolder("user_1/a.png", "profiles", "user_1")).toBe(false);
    expect(inFolder("user_1/pf-a.jpg", "posts", "user_1")).toBe(false);
    expect(keyOwner("user_1/a.pdf")).toBe("user_1");
  });
});

describe("planVideo", () => {
  const phone = { bytes: 130e6, seconds: 60, width: 1920, height: 1080, fps: 30 };

  it("shrinks a phone video to 720p at 2.5 Mbps, by its short side", () => {
    expect(planVideo(phone)).toEqual({ bitrate: 2_500_000, height: 720 });
    expect(planVideo({ ...phone, width: 1080, height: 1920 })).toEqual({ bitrate: 2_500_000, width: 720 });
  });

  it("caps the frame rate at 30 and never scales up", () => {
    expect(planVideo({ ...phone, fps: 59.94 })).toMatchObject({ frameRate: 30 });
    expect(planVideo({ ...phone, width: 640, height: 360 })).toEqual({ bitrate: 625_000 });
  });

  it("leaves already small videos alone", () => {
    expect(planVideo({ ...phone, bytes: 20e6 })).toBeNull();
  });

  it("lowers the bitrate so long videos fit, until that would ruin them", () => {
    const long = planVideo({ ...phone, bytes: 500e6, seconds: 600 })!;
    expect(long.bitrate).toBeLessThan(2_500_000);
    expect(((long.bitrate + 192_000) * 600) / 8).toBeLessThan(MAX_VIDEO_BYTES);
    expect(planVideo({ ...phone, bytes: 500e6, seconds: 3600 })).toBeNull();
  });

  it("gives up on videos it can't measure", () => {
    expect(planVideo({ ...phone, seconds: 0 })).toBeNull();
    expect(planVideo({ ...phone, seconds: NaN })).toBeNull();
  });
});

describe("partBuffer", () => {
  /** Writes `size` bytes in uneven chunks, then rewrites the header, the way the MP4 muxer does. */
  function write(size: number, header = new Uint8Array([9, 9, 9])) {
    const file = Uint8Array.from({ length: size }, (_, i) => i % 251);
    const got = new Map<number, Uint8Array>();
    const order: number[] = [];
    const buf = partBuffer((n, bytes) => (order.push(n), got.set(n, bytes.slice())));
    for (let at = 0; at < size; at += 777_777) buf.write(file.subarray(at, at + 777_777), at);
    const early = [...order];
    buf.write(header, 0);
    file.set(header, 0);
    const whole = buf.end();
    const parts = [...got].sort(([a], [b]) => a - b).map(([, b]) => b);
    return { file, whole, parts, order, early };
  }
  const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

  it("sends full parts while writing and part 1 last, with the rewritten header", () => {
    const { file, whole, parts, order, early } = write(PART_BYTES * 3 + 12_345);
    expect(whole).toBeNull();
    expect(early).toEqual([2, 3]);
    expect(order).toEqual([2, 3, 4, 1]);
    expect(parts.slice(0, -1).every((p) => p.length === PART_BYTES)).toBe(true);
    expect(same(Buffer.concat(parts), file)).toBe(true);
  });

  it("adds no empty part when the size is an exact multiple", () => {
    const { file, parts } = write(PART_BYTES * 2);
    expect(parts).toHaveLength(2);
    expect(same(Buffer.concat(parts), file)).toBe(true);
  });

  it("returns a small file whole instead", () => {
    const { file, whole, order } = write(PART_BYTES);
    expect(order).toEqual([]);
    expect(same(whole!, file)).toBe(true);
  });

  it("refuses to touch a part that already left, or to pass the size limit", () => {
    const buf = partBuffer(() => {});
    buf.write(new Uint8Array(PART_BYTES * 2), 0);
    expect(() => buf.write(new Uint8Array(1), PART_BYTES)).toThrow();
    expect(() => buf.write(new Uint8Array(1), PART_BYTES * MAX_PARTS)).toThrow("too large");
  });
});
