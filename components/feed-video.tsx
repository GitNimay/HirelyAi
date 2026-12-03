"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Icon, icons } from "./ui";

/*
 * Feed autoplay, like X: of the videos at least half on screen, the most visible one plays and every other one
 * pauses. One IntersectionObserver watches them all. Videos start muted (browsers only autoplay muted video);
 * unmuting one unmutes the feed for the session. A video the person paused stays paused until they press play.
 * A second observer drops the decoder once a clip is far off screen, and puts it back as it approaches.
 */
const MIN = 0.5;
const PLAY_DELAY = 150;
const ratios = new Map<HTMLVideoElement, number>();
const held = new WeakSet<HTMLVideoElement>();
const sources = new WeakMap<HTMLVideoElement, string>();
const near = new WeakMap<HTMLVideoElement, boolean>();
const restoreTime = new WeakMap<HTMLVideoElement, () => void>();
let active: HTMLVideoElement | null = null;
let muted = true;
let io: IntersectionObserver | undefined;
let nearIo: IntersectionObserver | undefined;
let playTimer: number | undefined;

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

// #t=0.1: iOS paints the first frame instead of a black box. Kept when the decoder is released and restored.
const withPoster = (src: string) => `${src}#t=0.1`;

function clearRestore(v: HTMLVideoElement) {
  const fn = restoreTime.get(v);
  if (!fn) return;
  v.removeEventListener("loadedmetadata", fn);
  restoreTime.delete(v);
}

/** Remember the painted box so removing src can't collapse the card. Tall clips are capped at max-h-[520px]. */
function lockBox(v: HTMLVideoElement) {
  const box = v.parentElement as HTMLElement | null;
  if (!box || box.style.aspectRatio || !v.videoWidth || !v.videoHeight) return;
  const width = box.clientWidth;
  const shown = v.clientHeight;
  const natural = width > 0 ? (width * v.videoHeight) / v.videoWidth : shown;
  box.style.aspectRatio =
    width > 0 && shown > 0 && natural > shown + 1 ? `${width} / ${shown}` : `${v.videoWidth} / ${v.videoHeight}`;
}

function detach(v: HTMLVideoElement) {
  if (!v.getAttribute("src")) return;
  if (v.currentTime > 0) v.dataset.t = String(v.currentTime);
  lockBox(v);
  clearRestore(v);
  v.removeAttribute("src");
  v.load();
}

function attach(v: HTMLVideoElement) {
  const src = sources.get(v);
  if (!src || v.getAttribute("src")) return;
  clearRestore(v);
  const t = Number(v.dataset.t || 0);
  if (t > 0) {
    const restore = () => {
      clearRestore(v);
      if (v.getAttribute("src")) v.currentTime = t;
    };
    restoreTime.set(v, restore);
    v.addEventListener("loadedmetadata", restore);
  }
  v.src = src;
}

function sync() {
  const next = document.hidden ? null : pickActive(ratios, active);
  const prev = active;
  if (prev && prev !== next) prev.pause();
  active = next;
  // The clip that just lost playback may already be outside the near margin; drop its decoder now
  if (prev && prev !== next && near.get(prev) === false) detach(prev);
  window.clearTimeout(playTimer);
  if (next?.paused && !held.has(next) && canAutoplay()) {
    const target = next;
    playTimer = window.setTimeout(() => {
      if (active === target && target.paused && !held.has(target) && canAutoplay()) play(target);
    }, PLAY_DELAY);
  }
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

function observeNear(v: HTMLVideoElement) {
  if (!nearIo) {
    nearIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLVideoElement;
          near.set(el, e.isIntersecting);
          if (e.isIntersecting) attach(el);
          else if (el !== active) detach(el);
        }
      },
      { rootMargin: "1000px" },
    );
  }
  nearIo.observe(v);
  return () => {
    nearIo!.unobserve(v);
    near.delete(v);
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
  const rangeRef = useRef<HTMLInputElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const [paused, setPaused] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [length, setLength] = useState(0);

  function paintTime(v: HTMLVideoElement) {
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    if (labelRef.current) labelRef.current.textContent = clock(Math.max(0, dur - v.currentTime));
    const range = rangeRef.current;
    // A drag owns the thumb; writing value here would snap it back
    if (!range || dragging.current) return;
    range.value = String(v.currentTime);
  }

  useLayoutEffect(() => {
    const v = ref.current!;
    sources.set(v, withPoster(src)); // the JSX src loads it with the HTML; the near observer drops/restores it after
    v.muted = muted; // fires volumechange when the feed is unmuted, which updates the button
    const stop = observe(v);
    const stopNear = observeNear(v);
    return () => {
      stop();
      stopNear();
      clearRestore(v);
      sources.delete(v);
      delete v.dataset.t;
      if (v.parentElement) v.parentElement.style.aspectRatio = "";
    };
  }, [src]);

  useLayoutEffect(() => {
    const v = ref.current;
    if (v && length > 0) paintTime(v);
  }, [length]);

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
        // React never rewrites an unchanged prop, so detach()/attach() keep control of it after hydration
        src={withPoster(src)}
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
        onTimeUpdate={(e) => paintTime(e.currentTarget)}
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
            ref={rangeRef}
            type="range"
            aria-label="Seek"
            min={0}
            max={length}
            step={0.1}
            defaultValue={0}
            onPointerDown={() => (dragging.current = true)}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
            onBlur={() => (dragging.current = false)}
            onChange={(e) => {
              const v = ref.current!;
              v.currentTime = Number(e.currentTarget.value);
              const dur = Number.isFinite(v.duration) ? v.duration : 0;
              if (labelRef.current) labelRef.current.textContent = clock(Math.max(0, dur - v.currentTime));
            }}
            className={cn("h-1 w-full cursor-pointer accent-white", extra)}
          />
        )}
        <div className="flex items-center gap-2">
          <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={toggle} className={chip}>
            <Icon d={paused ? icons.play : icons.pause} size={14} className="fill-current" />
          </button>
          {length > 0 && (
            <span ref={labelRef} className="rounded-md bg-black/70 px-1.5 py-0.5 text-xs tabular-nums text-white" />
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
