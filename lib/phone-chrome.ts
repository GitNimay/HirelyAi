/** Phone chrome rules, kept pure so they are testable without a browser (components/phone-chrome.tsx drives them). */

/** Pixels of travel in one direction before the bars react, so a resting thumb's jitter never flickers them. */
export const SLOP = 8;
/** Above this scroll offset the app bar always shows: it is still in its own slot at the top of the page. */
export const TOP = 56;

export type ChromeState = { hidden: boolean; anchor: number };

/**
 * Next state of the phone app bar after a scroll to `y`. `end` is the furthest real scroll offset (iOS overscroll past
 * it bounces back up, which must not count as scrolling up). Off phones the bars always show.
 * `anchor` is where the current direction started, so SLOP is measured from the last turning point.
 */
export function nextChrome(s: ChromeState, y: number, end: number, phone: boolean): ChromeState {
  if (!phone || y < TOP) return { hidden: false, anchor: y };
  if (y > end) return { hidden: s.hidden, anchor: end };
  if (y - s.anchor > SLOP) return { hidden: true, anchor: y };
  if (s.anchor - y > SLOP) return { hidden: false, anchor: y };
  // Still moving the way we already are: follow it, so a turn is measured from its turning point
  if ((s.hidden && y > s.anchor) || (!s.hidden && y < s.anchor)) return { hidden: s.hidden, anchor: y };
  return s;
}

/**
 * Pages that show the floating compose button on phones: where posting is the natural next step. Jobs, companies and
 * settings have their own primary action, and a second floating "+" there would read as "post a job" or
 * "create a page" (or cover a form's submit button). On a profile it shows only over posts: on the follower lists and
 * the resume tab it would sit on the Follow buttons and the visibility switches.
 */
export const showsFab = (pathname: string) =>
  /^\/dashboard(\/(network|notifications|post\/[^/]+))?$|^\/in\/[^/]+(\/(replies|media|likes))?$/.test(pathname);
