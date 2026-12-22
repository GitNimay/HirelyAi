/**
 * Which pages to load ahead of a click, and which part. Pure, so it can be tested without a browser or the router
 * (components/prefetch.tsx does the fetching).
 */

/** Pages of the signed-in app. They share one layout, and rendering them has no side effects a member could notice. */
const APP = /^\/(dashboard|in|company|settings)(\/|$)/;

/** The part of an `<a href>` the app navigates to ("/path?query"), or null when it isn't a page of the app. */
export function appPath(href: string, here: string): string | null {
  let url: URL;
  try {
    url = new URL(href, here);
  } catch {
    return null;
  }
  const from = new URL(here);
  if (url.origin !== from.origin || !APP.test(url.pathname)) return null;
  const path = url.pathname + url.search;
  return path === from.pathname + from.search ? null : path;
}

/**
 * The route a path belongs to: "/in/ada/about" and "/in/grace/about" are the same route. Every page of a route
 * shows the same skeleton, so one is enough for all of them.
 */
export const routeOf = (path: string) =>
  path
    .split(/[?#]/)[0]
    .replace(/^\/(in|company|dashboard\/post)\/[^/]+/, "/$1/*")
    .replace(/^\/dashboard\/jobs\/(?!post(?:\/|$))[^/]+/, "/dashboard/jobs/*");

/** Everything that acts on its own inside a clickable card (`data-href`), so pointing at it isn't aiming at the card. */
const CONTROLS = "a[href],[data-href],button,video,textarea,input,dialog,[role=menu]";

/**
 * What the pointer or focus is aiming at: a link, or a card or button that opens a page (`data-href`). A link marked
 * `data-in-place` handles its own click without leaving the page, so there's nothing to load.
 */
export function aimedAt(target: Element | null): { el: Element; href: string } | null {
  const el = target?.closest(CONTROLS);
  if (
    !el ||
    el.hasAttribute("data-in-place") ||
    el.hasAttribute("download") ||
    (el.getAttribute("target") ?? "_self") !== "_self"
  )
    return null;
  const href = el.getAttribute("data-href") ?? (el.matches("a") ? el.getAttribute("href") : null);
  return href ? { el, href } : null;
}
