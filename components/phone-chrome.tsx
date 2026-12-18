"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { nextChrome } from "@/lib/phone-chrome";

/**
 * Phones only: the app bar slides away while you scroll down and comes back as soon as you scroll up (X / Threads).
 * One passive listener, read once per frame, and the only write is a `data-chrome` attribute on <html> when the
 * direction flips (lib/phone-chrome.ts decides), so scrolling never re-renders React. The motion itself is CSS (globals.css, "Phone chrome").
 */
export function PhoneChrome() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    const phone = matchMedia("(width < 40rem)");
    let state = { hidden: false, anchor: window.scrollY };
    let frame = 0;

    const read = () => {
      frame = 0;
      const next = nextChrome(
        state,
        window.scrollY,
        document.documentElement.scrollHeight - window.innerHeight,
        phone.matches,
      );
      // The only DOM write, and only when the direction flips
      if (next.hidden !== state.hidden) {
        if (next.hidden) root.dataset.chrome = "hidden";
        else delete root.dataset.chrome;
      }
      state = next;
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
