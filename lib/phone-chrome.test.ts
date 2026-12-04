import { describe, expect, it } from "vitest";
import { nextChrome, showsFab, SLOP, TOP, type ChromeState } from "./phone-chrome";

const END = 5000; // a long page
/** Feeds scroll offsets through nextChrome like successive frames, returning `hidden` after each. */
const run = (ys: number[], phone = true, start: ChromeState = { hidden: false, anchor: 0 }) => {
  let s = start;
  return ys.map((y) => (s = nextChrome(s, y, END, phone)).hidden);
};

describe("nextChrome (phone app bar hide on scroll)", () => {
  it("hides once you scroll down past the top and the slop", () => {
    expect(run([TOP + 10, TOP + 30, TOP + 60])).toEqual([true, true, true]);
  });

  it("comes back on the first real scroll up", () => {
    expect(run([400, 800, 800 - SLOP - 1])).toEqual([true, true, false]);
  });

  it("ignores jitter smaller than the slop in either direction", () => {
    const shown = { hidden: false, anchor: 400 };
    expect(run([403, 398, 405, 400], true, shown)).toEqual([false, false, false, false]);
    const hidden = { hidden: true, anchor: 400 };
    expect(run([397, 402, 395], true, hidden)).toEqual([true, true, true]);
  });

  it("measures a turn from where the current direction started, not from the last flip", () => {
    // Scroll down a long way, then back up just over the slop: shows, even though we are far below the flip point
    expect(run([300, 1200, 2400, 2400 - SLOP - 1])).toEqual([true, true, true, false]);
  });

  it("always shows near the top of the page", () => {
    expect(run([400, TOP - 1], true)).toEqual([true, false]);
    expect(nextChrome({ hidden: true, anchor: 900 }, 0, END, true).hidden).toBe(false);
  });

  it("does not treat iOS overscroll bounce at the bottom as scrolling up", () => {
    let s: ChromeState = { hidden: true, anchor: END };
    s = nextChrome(s, END + 60, END, true); // rubber-band past the end
    s = nextChrome(s, END + 20, END, true); // bouncing back
    expect(s.hidden).toBe(true);
    expect(nextChrome(s, END, END, true).hidden).toBe(true);
  });

  it("never hides on tablets and desktops", () => {
    expect(run([400, 1200, 2400], false)).toEqual([false, false, false]);
  });
});

describe("showsFab (floating compose button on phones)", () => {
  it.each([
    "/dashboard",
    "/dashboard/network",
    "/dashboard/notifications",
    "/dashboard/post/p_1",
    "/in/nimesh",
    "/in/nimesh/replies",
    "/in/nimesh/media",
    "/in/nimesh/likes",
  ])("shows on %s, where posting is the next step", (path) => expect(showsFab(path)).toBe(true));

  it.each([
    "/dashboard/jobs",
    "/dashboard/jobs/post",
    "/dashboard/jobs/j_1/edit",
    "/dashboard/jobs/j_1/applicants/u_1",
    "/dashboard/companies",
    "/dashboard/companies/new",
    "/settings/profile",
    "/settings/account",
    "/dashboard/post/p_1/extra",
    "/in/nimesh/resume",
    "/in/nimesh/about",
    "/in/nimesh/followers",
    "/in/nimesh/following",
  ])("stays off %s, where it would cover the page's own actions", (path) => expect(showsFab(path)).toBe(false));
});
