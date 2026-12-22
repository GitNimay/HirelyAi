"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  createAppPrefetchRequestHeaders,
  deletePrefetchResponseSnapshot,
  getMountedSlotsHeader,
  getPrefetchCache,
  getPrefetchedUrls,
  hasPrefetchCacheEntryForNavigation,
  prefetchRscResponse,
  prepareNavigationPrefetchSnapshot,
  snapshotRscResponse,
  type PrefetchCacheEntry,
} from "vinext/shims/app-router-navigation";
import { resolveAppPrefetchRscRequest } from "vinext/shims/internal/app-prefetch-rsc-request";
import { aimedAt, appPath, routeOf } from "@/lib/prefetch";
import { onPush } from "./use-realtime";

/** Resting on a link this long means aiming at it, not passing over it. Cards are big and easy to rest on: longer. */
const LINK_DWELL = 60;
const CARD_DWELL = 150;
/** A page loaded ahead is used for this long. After that a click loads it again. */
const FRESH = 15_000;
/** The router keeps a skeleton for 5 minutes. */
const SHELL_TTL = 4.5 * 60_000;

/** Runs `work` when the browser has nothing better to do (Safari has no requestIdleCallback). Returns a cancel. */
function whenIdle(work: () => void) {
  if (!window.requestIdleCallback) {
    const id = setTimeout(work, 500);
    return () => clearTimeout(id);
  }
  const id = requestIdleCallback(work, { timeout: 2000 });
  return () => cancelIdleCallback(id);
}

const ours = new WeakSet<PrefetchCacheEntry>();
const shells = new Map<string, number>();
/** The page loaded ahead for the click that's coming, so pressing a link you rested on doesn't load it twice. */
let coming: { path: string; at: number } | null = null;
/** Changes on their way to the server (server actions, uploads). */
let writing = 0;

/**
 * Drops every page the router could show without asking the server, except ones loaded ahead in the last `keep` ms.
 * Pages here are always fresh when you open them, and loading them ahead mustn't change that.
 */
function drop(keep = 0) {
  if (!keep) coming = null;
  const cache = getPrefetchCache();
  const now = Date.now();
  for (const [key, entry] of [...cache]) {
    if (entry.cacheForNavigation === false || entry.optimisticRouteShell || entry.prefetchKind === "route-tree")
      continue;
    if (ours.has(entry) && now - entry.timestamp < keep) continue;
    if (entry.snapshot) deletePrefetchResponseSnapshot(key, entry.snapshot);
    else {
      cache.delete(key);
      getPrefetchedUrls().delete(key);
    }
  }
}

/** The request the router would make for a page. */
async function requestFor(path: string) {
  const slots = getMountedSlotsHeader();
  const headers = createAppPrefetchRequestHeaders({
    fetchPriority: "high",
    mountedSlotsHeader: slots,
    prefetchKind: "full",
  });
  const { rscUrl } = await resolveAppPrefetchRscRequest({ fullHref: path, headers, rewrittenPrefetchHref: null });
  return { slots, headers, rscUrl };
}

let codeLoaded = false;
/** The code of the main sections (app/sections/page.tsx), once per visit: about 60 KB, on low priority. */
async function loadCode() {
  if (codeLoaded) return;
  codeLoaded = true;
  const { headers, rscUrl } = await requestFor("/sections");
  const res = await fetch(rscUrl, { headers, priority: "low" });
  if (res.ok) await prepareNavigationPrefetchSnapshot(await snapshotRscResponse(res));
}

/**
 * Loads a page ahead, for the click that is probably coming. Not router.prefetch: that one may answer from a page you
 * visited up to 5 minutes ago (old likes, old counts), and this must always ask the server.
 */
async function loadAhead(path: string) {
  if (writing || (coming?.path === path && Date.now() - coming.at < FRESH)) return;
  drop(FRESH);
  const mine = (coming = { path, at: Date.now() });
  const { slots, headers, rscUrl } = await requestFor(path);
  // Dropped, or already clicked: then the router is loading it
  if (coming !== mine || writing || hasPrefetchCacheEntryForNavigation(rscUrl, null, slots)) return;
  prefetchRscResponse(rscUrl, fetch(rscUrl, { headers, credentials: "include" }), null, slots, undefined, {
    cacheForNavigation: true,
    dynamicStaleTime: "full-prefetch",
    fallbackTtlMs: FRESH,
    prefetchKind: "navigation",
    prepareSnapshot: prepareNavigationPrefetchSnapshot,
  });
  const entry = getPrefetchCache().get(rscUrl);
  if (entry) ours.add(entry);
}

/**
 * Counts writes by watching fetch: server actions have no other hook, and a missed one would show old data.
 * Installed once and left in place: analytics may have wrapped it since, so taking it out isn't safe.
 */
let watching = false;
function watchWrites() {
  if (watching) return;
  watching = true;
  const original = window.fetch;
  window.fetch = async (input, init) => {
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    // /relay is analytics (worker/index.ts)
    if (/^(get|head)$/i.test(method) || url.origin !== location.origin || url.pathname.startsWith("/relay"))
      return original(input, init);
    writing++;
    drop();
    try {
      return await original(input, init);
    } finally {
      writing--;
      drop();
    }
  };
}

/** Members who asked their browser to save data only load what they open. */
const saveData = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/**
 * Makes opening a page feel instant, for every link in the signed-in app at once (mounted in the dashboard layout):
 * - the skeleton of each route you can see a link to, and the code of the main sections, load once, when the browser is idle
 * - the page itself is loaded when you rest on a link, tab to it or touch it, so it's usually there when you click
 */
export function Prefetch() {
  const router = useRouter();
  const pathname = usePathname();

  // Skeletons
  useEffect(() => {
    const load = () => {
      if (saveData()) return;
      for (const a of document.querySelectorAll("a[href^='/'],[data-href]")) {
        const box = a.getBoundingClientRect();
        if (!box.width || box.top > innerHeight + 250) continue;
        const path = appPath(a.getAttribute("data-href") ?? a.getAttribute("href")!, location.href);
        if (!path || Date.now() - (shells.get(routeOf(path)) ?? -Infinity) < SHELL_TTL) continue;
        shells.set(routeOf(path), Date.now());
        router.prefetch(path);
      }
      loadCode().catch(() => {});
    };
    return whenIdle(load);
  }, [pathname, router]);

  // Pages
  useEffect(() => {
    let timer = 0;
    let aim: Element | null = null;
    const at = (e: Event, dwell?: number) => {
      const next = aimedAt(e.target instanceof Element ? e.target : null);
      if (next?.el === aim && dwell === undefined) return;
      clearTimeout(timer);
      aim = next?.el ?? null;
      const path = next && !saveData() && appPath(next.href, location.href);
      if (!path) return;
      const wait = dwell ?? (next.el.matches("article") ? CARD_DWELL : LINK_DWELL);
      timer = window.setTimeout(() => loadAhead(path).catch(() => {}), wait);
    };
    const cancel = () => {
      clearTimeout(timer);
      aim = null;
    };
    const over = (e: PointerEvent) => e.pointerType === "mouse" && at(e);
    // A finger may be starting to scroll: that sends pointercancel within a few frames. A mouse press is a click.
    const down = (e: PointerEvent) => e.button === 0 && at(e, e.pointerType === "mouse" ? 0 : LINK_DWELL);
    const focus = (e: FocusEvent) => e.target instanceof Element && e.target.matches(":focus-visible") && at(e);
    // Before the router sees the click: nothing older than FRESH may answer it
    const click = () => {
      clearTimeout(timer);
      drop(FRESH);
      coming = null;
    };
    const passive = { passive: true, capture: true };
    document.addEventListener("pointerover", over, passive);
    document.addEventListener("pointerdown", down, passive);
    document.addEventListener("pointercancel", cancel, passive);
    document.documentElement.addEventListener("pointerleave", cancel, passive);
    document.addEventListener("focusin", focus, passive);
    document.addEventListener("click", click, passive);
    watchWrites();
    const unsubscribe = onPush(() => drop());
    return () => {
      cancel();
      document.removeEventListener("pointerover", over, passive);
      document.removeEventListener("pointerdown", down, passive);
      document.removeEventListener("pointercancel", cancel, passive);
      document.documentElement.removeEventListener("pointerleave", cancel, passive);
      document.removeEventListener("focusin", focus, passive);
      document.removeEventListener("click", click, passive);
      unsubscribe();
      drop();
    };
  }, []);

  return null;
}
