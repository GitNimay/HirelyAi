"use client";

import { useUser } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import type { PostHog } from "posthog-js";
import { isAuthPath } from "@/lib/auth-paths";

// Same cookie the server reads (lib/analytics.ts OPT_OUT_COOKIE); "off" = the member turned usage analytics off
const optedOut = () => /(?:^|; )analytics=off(?:;|$)/.test(document.cookie);

// Emails and phone numbers anywhere in recorded page text (applicant lists, profiles) become asterisks
const PRIVATE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{7,}\d/gi;

let client: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;
// Latest identify/reset chosen before posthog-js arrives. Applied once init finishes.
let queued: { id: string | null } | null = null;
let armed = false;

function applyIdentity(ph: PostHog, id: string | null) {
  if (id && ph.get_distinct_id() !== id) ph.identify(id);
  else if (!id && ph.get_distinct_id().startsWith("user_")) ph.reset();
}

function load() {
  if (client?.__loaded) return Promise.resolve(client);
  // Off before the chunk is fetched: don't download it
  if (optedOut()) return Promise.resolve(null);
  if (!loading) {
    loading = import("posthog-js")
      .then(({ default: posthog }) => {
        if (!posthog.__loaded) {
          // Toggled off while the chunk was in flight: never init
          if (optedOut()) {
            loading = null;
            return null;
          }
          const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
          if (!key) return null;
          posthog.init(key, {
            api_host: "/relay", // worker/index.ts proxies it to PostHog
            ui_host: "https://us.posthog.com",
            defaults: "2026-08-30",
            person_profiles: "identified_only", // anonymous landing visitors stay cheap events, not people
            capture_exceptions: true,
            // Which pages record is set in PostHog (URL triggers): dashboard, jobs, companies, posts. Never sign-in, onboarding, interviews.
            session_recording: {
              maskAllInputs: true,
              maskTextSelector: "*",
              maskTextFn: (text) => text.replace(PRIVATE, (m) => "*".repeat(m.length)),
              recordHeaders: false,
              recordBody: false,
            },
          });
          // Only called with the cookie on: clear an opt-out PostHog kept in storage from an earlier "off"
          if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing();
        }
        client = posthog;
        if (queued) {
          applyIdentity(posthog, queued.id);
          queued = null;
        }
        return posthog;
      })
      .catch(() => {
        loading = null;
        return null;
      });
  }
  return loading;
}

// Off the first paint: idle, or the moment the tab hides so a quick bounce still records the pageview.
function arm() {
  if (armed || optedOut()) return;
  armed = true;
  let cancel = () => {};
  const go = () => {
    cancel();
    document.removeEventListener("visibilitychange", onHide);
    void load();
  };
  const onHide = () => {
    if (document.visibilityState === "hidden") go();
  };
  document.addEventListener("visibilitychange", onHide);
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(go, { timeout: 3000 });
    cancel = () => cancelIdleCallback(id);
  } else {
    const id = window.setTimeout(go, 3000);
    cancel = () => window.clearTimeout(id);
  }
}

/**
 * The auth pages' pageview, without posthog-js (about 270 KB with its add-ons, on a page people leave in seconds). Uses
 * the id PostHog already gave this browser, so the visit → sign-in funnel stays joined up. The full library still loads
 * if something breaks, to report it.
 */
function lightPageview() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  let id: string = crypto.randomUUID();
  try {
    const saved = document.cookie.match(new RegExp(`(?:^|; )ph_${key}_posthog=([^;]+)`))?.[1];
    if (saved) id = JSON.parse(decodeURIComponent(saved)).distinct_id ?? id;
  } catch {}
  const properties = {
    $current_url: location.origin + location.pathname, // no query: it can hold one-time sign-in tokens
    $host: location.host,
    $pathname: location.pathname,
    $process_person_profile: false,
  };
  navigator.sendBeacon(
    "/relay/i/v0/e/",
    new Blob([JSON.stringify({ api_key: key, event: "$pageview", distinct_id: id, properties })], {
      type: "application/json",
    }),
  );
}

/** Turn usage analytics on or off for this browser (Settings → Account). Server events check the same cookie. */
export function setAnalytics(on: boolean) {
  document.cookie = `analytics=${on ? "on" : "off"}; path=/; max-age=31536000; samesite=lax`;
  if (client?.__loaded) {
    if (on) client.opt_in_capturing();
    else client.opt_out_capturing();
    return;
  }
  // On before the chunk arrives: start now. Off: the cookie keeps load() from ever fetching it.
  if (on) void load();
}

export const analyticsOn = () => !optedOut();

/** Starts PostHog once, and ties it to the Clerk user: their id is the distinct id, nothing else about them is sent. */
export function Analytics() {
  const { isLoaded, user } = useUser();
  const path = usePathname();
  const light = isAuthPath(path);
  useEffect(() => {
    if (optedOut()) return;
    if (!light) return arm();
    lightPageview();
    const report = (e: ErrorEvent | PromiseRejectionEvent) =>
      void load().then((ph) => ph?.captureException("reason" in e ? e.reason : e.error));
    addEventListener("error", report, { once: true });
    addEventListener("unhandledrejection", report, { once: true });
    return () => {
      removeEventListener("error", report);
      removeEventListener("unhandledrejection", report);
    };
  }, [light, path]);
  useEffect(() => {
    if (!isLoaded) return;
    const id = user?.id ?? null;
    if (client?.__loaded) applyIdentity(client, id);
    else queued = { id };
  }, [isLoaded, user]);
  return null;
}
