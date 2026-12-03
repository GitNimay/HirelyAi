"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Icon, icons } from "./ui";

/*
 * Feed autoplay, like X: of the videos at least half on screen, the most visible one plays and every other one
 * pauses. One IntersectionObserver watches them all. Videos start muted (browsers only autoplay muted video);
 * unmuting one unmutes the feed for the session. A video the person paused stays paused until they press play.
 */
const MIN = 0.5;
const ratios = new Map<HTMLVideoElement, number>();
const held = new WeakSet<HTMLVideoElement>();
let active: HTMLVideoElement | null = null;
let muted = true;
let io: IntersectionObserver | undefined;

/** The video to play: the most visible one at or over `min`, keeping `current` on a tie so playback doesn't hop. */
export function pickActive<T>(seen: Map<T, number>, current: T | null, min = MIN): T | null {
  let best: T | null = current !== null && (seen.get(current) ?? 0) >= min ? current : null;
  for (const [v, r] of seen) if (r >= min && r > (best === null ? 0 : seen.get(best)!)) best = v;
  return best;
}

// Reduced motion and data saver: nothing plays until the person presses play
const canAutoplay = () =>
  !matchMedia("(prefers-reduced-motion: reduce)").matches &&
  !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

function setMuted(m: boolean) {
  muted = m;
  for (const v of ratios.keys()) v.muted = m;
}

function play(v: HTMLVideoElement) {
  v.muted = muted;
  v.play().catch((e: DOMException) => {
    // Sound can be refused without a fresh tap (iOS): fall back to muted, like a first visit
    if (e.name !== "NotAllowedError" || v.muted) return;
    setMuted(true);
    v.play().catch(() => {});
  });
}

function sync() {
  const next = document.hidden ? null : pickActive(ratios, active);
  if (active && active !== next) active.pause();
  active = next;
  if (next?.paused && !held.has(next) && canAutoplay()) play(next);
}

function observe(v: HTMLVideoElement) {
  if (!io) {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ratios.set(e.target as HTMLVideoElement, e.intersectionRatio);
        sync();
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    document.addEventListener("visibilitychange", sync); // pause in a background tab, resume on return
  }
  ratios.set(v, 0);
  io.observe(v);
  return () => {
    io!.unobserve(v);
    ratios.delete(v);
    if (active === v) active = null;
    sync();
  };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const chip =
  "pointer-events-auto flex size-8 max-sm:size-10 items-center justify-center rounded-full bg-black/70 text-white outline-none transition-colors hover:bg-black focus-visible:ring-2 focus-visible:ring-white";
// Shown on hover, keyboard focus or while paused (touch has no hover: tap to pause, then scrub)
const extra =
  "pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-data-paused:pointer-events-auto group-data-paused:opacity-100";

export function FeedVideo({ src }: { src: string }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);

  useEffect(() => {
    ref.current!.muted = muted; // fires volumechange when the feed is unmuted, which updates the button
    return observe(ref.current!);
  }, []);

  function toggle() {
    const v = ref.current!;
    if (v.paused) {
      held.delete(v);
      play(v);
    } else {
      held.add(v);
      v.pause();
    }
  }

  function fullscreen() {
    const v = ref.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (document.fullscreenElement) document.exitFullscreen();
    else if (typeof box.current!.requestFullscreen === "function") box.current!.requestFullscreen().catch(() => {});
    else v.webkitEnterFullscreen?.(); // iPhone: only the native player goes full screen
  }

  return (
    <div
      ref={box}
      data-paused={paused || undefined}
      className="group relative mt-3 flex items-center justify-center overflow-hidden rounded-2xl border border-border bg-black"
    >
      <video
        ref={ref}
        src={`${src}#t=0.1`} // #t: iOS paints the first frame instead of a black box
        playsInline
        muted
        loop
        preload="metadata"
        onClick={toggle}
        onPlay={(e) => {
          // One video at a time, whether autoplay or a tap started it
          for (const o of ratios.keys()) if (o !== e.currentTarget) o.pause();
          active = e.currentTarget;
          setPaused(false);
        }}
        onPause={() => setPaused(true)}
        onVolumeChange={(e) => setIsMuted(e.currentTarget.muted)}
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        className="block max-h-[520px] w-full cursor-pointer group-[:fullscreen]:h-full group-[:fullscreen]:max-h-none"
      />
      {paused && (
        <span className="pointer-events-none absolute flex size-14 items-center justify-center rounded-full bg-black/70 text-white">
          <Icon d={icons.play} size={24} className="ml-0.5 fill-current" />
        </span>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-2">
        {length > 0 && (
          <input
            type="range"
            aria-label="Seek"
            min={0}
            max={length}
            step={0.1}
            value={at}
            onChange={(e) => (ref.current!.currentTime = Number(e.currentTarget.value))}
            className={cn("h-1 w-full cursor-pointer accent-white", extra)}
          />
        )}
        <div className="flex items-center gap-2">
          <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={toggle} className={chip}>
            <Icon d={paused ? icons.play : icons.pause} size={14} className="fill-current" />
          </button>
          {length > 0 && (
            <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-xs tabular-nums text-white">
              {clock(Math.max(0, length - at))}
            </span>
          )}
          <span className="flex-1" />
          <button type="button" aria-label="Full screen" onClick={fullscreen} className={cn(chip, extra)}>
            <Icon d={icons.expand} size={14} />
          </button>
          <button
            type="button"
            aria-label={isMuted ? "Unmute" : "Mute"}
            aria-pressed={!isMuted}
            onClick={() => setMuted(!isMuted)}
            className={chip}
          >
            <Icon d={isMuted ? icons.muted : icons.volume} size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
