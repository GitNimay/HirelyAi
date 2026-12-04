"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

// Pixels of travel in one direction before the bars react, so a resting thumb's jitter never flickers them
const SLOP = 8;
// Below this the app bar always shows (it is still in its own slot at the top of the page)
const TOP = 56;

/**
 * Phones only: the app bar slides away while you scroll down and comes back as soon as you scroll up (X / Threads).
 * One passive listener, read once per frame, and the only write is a `data-chrome` attribute on <html> when the
 * direction flips, so scrolling never re-renders React. The motion itself is CSS (globals.css, "Phone chrome").
 */
export function PhoneChrome() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    const phone = matchMedia("(width < 40rem)");
    let anchor = window.scrollY;
    let hidden = false;
    let frame = 0;

    const set = (h: boolean) => {
      if (h === hidden) return;
      hidden = h;
      if (h) root.dataset.chrome = "hidden";
      else delete root.dataset.chrome;
    };
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      // iOS overscroll at the bottom reports a bounce back up: ignore anything past the end of the page
      const end = document.documentElement.scrollHeight - window.innerHeight;
      if (!phone.matches || y < TOP) {
        set(false);
        anchor = y;
      } else if (y > end) {
        anchor = end;
      } else if (y - anchor > SLOP) {
        set(true);
        anchor = y;
      } else if (anchor - y > SLOP) {
        set(false);
        anchor = y;
      } else if ((hidden && y > anchor) || (!hidden && y < anchor)) {
        anchor = y; // keep following the current direction so the slop is measured from its turning point
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    phone.addEventListener("change", read);
    return () => {
      window.removeEventListener("scroll", onScroll);
      phone.removeEventListener("change", read);
      cancelAnimationFrame(frame);
      delete root.dataset.chrome;
    };
    // Re-armed per page: a new page always starts with its bars in view
  }, [pathname]);

  return null;
}
