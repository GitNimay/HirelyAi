import {
  BlobSource,
  canEncodeAudio,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  Quality,
  StreamTarget,
  WEBM,
} from "mediabunny";
import { planVideo } from "@/lib/media";

/**
 * Re-encodes a video to 720p H.264 with the device's own hardware encoder (WebCodecs), handing out the MP4 as it is
 * written so it can upload meanwhile. False when the file should go up as it is: already small, or this browser can't
 * convert it without losing a track. Loaded on demand (components/upload.ts): Mediabunny only matters to people posting video.
 */
export async function shrinkVideo(
  file: Blob,
  signal: AbortSignal,
  onWrite: (data: Uint8Array, position: number) => void,
  onProgress: (fraction: number) => void,
): Promise<boolean> {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return false;
    const [seconds, width, height, stats, aac] = await Promise.all([
      input.computeDuration(),
      track.getDisplayWidth(),
      track.getDisplayHeight(),
      track.computePacketStats(120),
      canEncodeAudio("aac"),
    ]);
    const plan = planVideo({ bytes: file.size, seconds, width, height, fps: stats.averagePacketRate });
    if (!plan) return false;
    const { bitrate, ...frame } = plan;

    const conversion = await Conversion.init({
      input,
      output: new Output({
        // The index goes at the front, so the video starts playing before it has fully downloaded
        format: new Mp4OutputFormat({ fastStart: "reserve" }),
        target: new StreamTarget(new WritableStream({ write: ({ data, position }) => onWrite(data, position) })),
      }),
      video: { codec: "avc", quality: new Quality({ bitrate }), ...frame },
      audio: aac ? { codec: "aac" } : {}, // AAC already in the file is copied, not re-encoded
      tags: {}, // phones write where the video was filmed into these
    });
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.isVideoTrack() || d.track.isAudioTrack()))
      return false;
    conversion.onProgress = onProgress;
    const cancel = () => void conversion.cancel();
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel);
    try {
      await conversion.execute();
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    return true;
  } finally {
    input.dispose();
  }
}
