"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

/** Sets --fit on the returned element to its width / `width`, so a child drawn at `width` px can scale to it.
    Before hydration CSS works it out itself where it can divide lengths (see `fitScale`). */
export function useFit<T extends HTMLElement>(width: number) {
  const ref = useRef<T>(null);
  useFitOn(ref, width);
  return ref;
}

/** useFit for an element that already has a ref */
export function useFitOn(ref: RefObject<HTMLElement | null>, width: number) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => el.style.setProperty("--fit", String(e.contentRect.width / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, width]);
}

/** The scale for a child drawn at `width` px: --fit from useFit, else container units (the parent must be an
    inline-size container) */
export const fitScale = (width: number) => `scale(var(--fit, calc(100cqw / ${width}px)))`;

/* A product mockup drawn at its desktop size and scaled down as one picture, so a phone shows the same window the
   desktop does instead of a squeezed or cropped layout. Scales up to `max` (default 1): the box stops at
   `width * max`.
   `mock` switches off the app's phone-only tap-target sizes inside (globals.css). */
export function Fit({
  width,
  height,
  max = 1,
  className = "",
  children,
}: {
  width: number;
  height: number;
  max?: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useFit<HTMLDivElement>(width);
  return (
    <div
      ref={ref}
      className={`mock relative w-full [container-type:inline-size] ${className}`}
      style={{ maxWidth: width * max, aspectRatio: `${width} / ${height}` }}
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{ width, height, transform: fitScale(width) } as CSSProperties}
      >
        {children}
      </div>
    </div>
  );
}

/** A box that only sets --fit (and is an inline-size container), for art that scales its own layers with fitScale */
export function FitBox({
  width,
  className = "",
  children,
}: {
  width: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useFit<HTMLDivElement>(width);
  return (
    <div ref={ref} aria-hidden className={`[container-type:inline-size] ${className}`}>
      {children}
    </div>
  );
}
