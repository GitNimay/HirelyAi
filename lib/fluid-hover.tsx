"use client";

// Fluid hover: one highlight that springs to the item nearest the cursor, so it never blinks between rows.
// Trimmed port of https://www.fluidfunctionalism.com/r/use-fluid-hover.json (and /r/springs.json), on `motion` instead of framer-motion.
// Items are found by selector. Rects are cached on pointer enter and dropped on scroll, resize, or DOM edits,
// so a move only hit-tests the cache. Callers still register nothing.

import { AnimatePresence, motion, useReducedMotion, type Transition } from "motion/react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "./utils";

/** Motion tiers: enter is a critically damped spring, exit one tier quicker. Never hand-write a duration. */
export const spring = {
  fast: { type: "spring" as const, duration: 0.08, bounce: 0, exit: { duration: 0.06 } },
  moderate: { type: "spring" as const, duration: 0.16, bounce: 0, exit: { duration: 0.12 } },
  slow: { type: "spring" as const, duration: 0.24, bounce: 0.12, exit: { duration: 0.16 } },
};

export type Rect = { top: number; left: number; width: number; height: number };
type Span = { start: number; size: number; cross?: Span }; // cross: the other axis, for grids
type ItemCache = { items: HTMLElement[]; spans: Span[] };

/** The item the pointer is inside wins; otherwise the one whose center is nearest (along the axis, or in the plane for a grid). */
function pickNearest(point: number, spans: readonly Span[], cross?: number) {
  let nearest: number | null = null;
  let best = Infinity;
  const off = (p: number, { start, size }: Span) => Math.abs(p - (start + size / 2));
  const inside = (p: number, { start, size }: Span) => p >= start && p <= start + size;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    if (inside(point, s) && (cross === undefined || !s.cross || inside(cross, s.cross))) return i;
    const d = Math.hypot(off(point, s), cross !== undefined && s.cross ? off(cross, s.cross) : 0);
    if (d < best) [best, nearest] = [d, i];
  }
  return nearest;
}

/** Viewport spans for hit-testing. Measured on pointer entry; dropped on scroll, resize, or a DOM edit while the pointer is inside. */
function useHoverSpans<T extends HTMLElement>(
  container: RefObject<T | null>,
  selector: string,
  axis: "x" | "y" | "xy",
) {
  const cache = useRef<ItemCache | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const read = () => {
    const box = container.current;
    if (!box) {
      cache.current = null;
      return null;
    }
    const items = Array.from(box.querySelectorAll<HTMLElement>(selector));
    const next: ItemCache = {
      items,
      spans: items.map((el) => {
        const r = el.getBoundingClientRect();
        const y = { start: r.top, size: r.height };
        if (axis === "xy") return { ...y, cross: { start: r.left, size: r.width } };
        return axis === "x" ? { start: r.left, size: r.width } : y;
      }),
    };
    cache.current = next;
    return next;
  };
  // Only while the pointer is inside. A page of menus would otherwise each hold a scroll listener and an observer.
  const watch = () => {
    const box = container.current;
    if (!box || stop.current) return;
    const invalidate = (records?: MutationRecord[]) => {
      // The highlight writes its style every animation frame. That is not an item moving.
      if (
        records?.every((r) =>
          (r.target instanceof Element ? r.target : r.target.parentElement)?.closest("[data-fluid-highlight]"),
        )
      )
        return;
      cache.current = null;
    };
    const mo = new MutationObserver(invalidate);
    mo.observe(box, { childList: true, subtree: true, attributes: true });
    const onScroll = () => invalidate();
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    stop.current = () => {
      mo.disconnect();
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onScroll);
      stop.current = null;
    };
  };
  const unwatch = () => stop.current?.();
  useEffect(() => () => stop.current?.(), []);
  return { cache, read, watch, unwatch };
}

/**
 * Spread `handlers` on a `relative` container whose items match `selector`, and render <FluidHoverHighlight hover={…} /> inside it
 * before the items (give items `relative` so they paint above). `gapClick` routes a click between rows to the lit one.
 */
export function useFluidHover<T extends HTMLElement>(
  container: RefObject<T | null>,
  { selector, axis = "y", gapClick = true }: { selector: string; axis?: "x" | "y" | "xy"; gapClick?: boolean },
) {
  const [active, setActive] = useState<{ el: HTMLElement; rect: Rect } | null>(null);
  const [session, setSession] = useState(0); // bumps per pointer entry so the highlight fades in fresh instead of sliding from the last spot
  const frame = useRef<number | null>(null);
  const spans = useHoverSpans(container, selector, axis);
  useEffect(() => () => void (frame.current !== null && cancelAnimationFrame(frame.current)), []);

  // offset* (layout space, relative to the container) so a scale-in on the panel doesn't skew the highlight
  const show = useCallback(
    (el: HTMLElement | null | undefined) => {
      const box = container.current;
      if (!el || !box) return setActive(null);
      let top = el.offsetTop;
      let left = el.offsetLeft;
      for (
        let p = el.offsetParent as HTMLElement | null;
        p && p !== box && box.contains(p);
        p = p.offsetParent as HTMLElement | null
      ) {
        top += p.offsetTop;
        left += p.offsetLeft;
      }
      const rect = { top, left, width: el.offsetWidth, height: el.offsetHeight };
      setActive((a) =>
        a?.el === el &&
        a.rect.top === top &&
        a.rect.left === left &&
        a.rect.width === rect.width &&
        a.rect.height === rect.height
          ? a
          : { el, rect },
      );
    },
    [container],
  );

  const clear = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setActive(null);
  }, []);

  const handlers = {
    onMouseEnter: () => {
      setSession((n) => n + 1);
      spans.watch();
      spans.read();
    },
    onMouseLeave: () => {
      spans.unwatch();
      clear();
    },
    onMouseMove: (e: React.MouseEvent) => {
      const point = axis === "x" ? e.clientX : e.clientY;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        const cached = spans.cache.current ?? spans.read();
        if (!cached) return show(null);
        const i = pickNearest(point, cached.spans, axis === "xy" ? e.clientX : undefined);
        show(i === null ? null : cached.items[i]);
      });
    },
    onClick: (e: React.MouseEvent) => {
      const t = e.target as Element;
      if (
        !gapClick ||
        !active ||
        !t.isConnected ||
        t.closest(`${selector}, input, textarea, select, button, a, [role='button']`)
      )
        return;
      active.el.click();
    },
  };

  return { rect: active?.rect ?? null, session, handlers, show, clear };
}

/** The springed fill. Reduced motion keeps the fade and drops the travel. */
export function FluidHoverHighlight({
  hover,
  className,
}: {
  hover: ReturnType<typeof useFluidHover>;
  className?: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const r = hover.rect;
  const target = r && { x: r.left, y: r.top, width: r.width, height: r.height };
  const transition: Transition = { ...(reduce ? { duration: 0 } : spring.fast), opacity: { duration: 0.08 } };
  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key={hover.session}
          data-fluid-highlight
          aria-hidden
          className={cn("pointer-events-none absolute left-0 top-0 bg-surface-hover", className)}
          initial={{ opacity: 0, ...target }}
          animate={{ opacity: 1, ...target }}
          exit={{ opacity: 0, transition: spring.fast.exit }}
          transition={transition}
        />
      )}
    </AnimatePresence>
  );
}

/** The quiet row fill used across the app. */
export const fluidFill = "bg-surface light:bg-surface-hover";

/** Dashed edge-to-edge separator between rows; hidden after the last row and on either side of the hovered one. */
export const fluidRow =
  "relative after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-b after:border-dashed after:border-border last:after:hidden hover:after:hidden has-[+*:hover]:after:hidden";

/** A list whose items (matched by `selector`, each `relative` so it paints above the fill) share one springing hover fill. */
export function FluidList({
  as: Tag = "ul",
  selector,
  axis,
  className,
  highlight = fluidFill,
  children,
  ...rest
}: {
  as?: "ul" | "ol" | "div" | "nav";
  selector: string;
  axis?: "x" | "y" | "xy";
  className?: string;
  highlight?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "className" | "children">) {
  const box = useRef<HTMLElement>(null);
  const hover = useFluidHover(box, { selector, axis, gapClick: false });
  return (
    <Tag ref={box as never} {...rest} {...hover.handlers} className={cn("relative", className)}>
      <FluidHoverHighlight hover={hover} className={highlight} />
      {children}
    </Tag>
  );
}
