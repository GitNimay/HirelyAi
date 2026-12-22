// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Entry = { cacheForNavigation?: boolean; optimisticRouteShell?: boolean; timestamp: number; snapshot?: object };
const router = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  prefetch: vi.fn(),
  push: (() => {}) as (e: unknown) => void,
}));
const cache = router.cache as Map<string, Entry>;

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => router }));
vi.mock("vinext/shims/internal/app-prefetch-rsc-request", () => ({
  resolveAppPrefetchRscRequest: async ({ fullHref }: { fullHref: string }) => ({ rscUrl: fullHref }),
}));
vi.mock("vinext/shims/app-router-navigation", () => ({
  createAppPrefetchRequestHeaders: () => new Headers(),
  deletePrefetchResponseSnapshot: (key: string) => router.cache.delete(key),
  getMountedSlotsHeader: () => null,
  getPrefetchCache: () => router.cache,
  getPrefetchedUrls: () => new Set(),
  hasPrefetchCacheEntryForNavigation: (url: string) => router.cache.has(url),
  prefetchRscResponse: (url: string) =>
    router.cache.set(url, { cacheForNavigation: true, timestamp: Date.now(), snapshot: {} }),
  prepareNavigationPrefetchSnapshot: vi.fn(),
  snapshotRscResponse: vi.fn(),
}));
vi.mock("./use-realtime", () => ({
  onPush: (h: (e: unknown) => void) => {
    router.push = h;
    return () => {};
  },
}));
import { Prefetch } from "./prefetch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let answer: (r: Response) => void;
const server = vi.fn((_url: unknown, init?: RequestInit) =>
  init?.method ? new Promise<Response>((ok) => (answer = ok)) : Promise.resolve(new Response()),
);
window.fetch = server as unknown as typeof fetch; // <Prefetch> wraps it once, for good

const $ = (id: string) => document.getElementById(id)!;
const fire = (id: string, type: string, pointerType = "mouse") =>
  $(id).dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType, button: 0 }));
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const loaded = () => [...cache.keys()];

beforeEach(async () => {
  vi.useFakeTimers();
  // happy-dom has no layout: every link is on screen
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 10, 10));
  server.mockClear();
  cache.clear();
  window.location.href = "https://hirely.test/dashboard";
  document.body.innerHTML = `<a id="jobs" href="/dashboard/jobs">Jobs</a><a id="ada" href="/in/ada">Ada</a><a href="/in/grace">Grace</a>
    <article id="card" data-href="/dashboard/post/1"><button id="like">Like</button><p id="text">Hi</p></article><div id="app"></div>`;
  root = createRoot($("app"));
  await act(async () => root.render(<Prefetch />));
  await wait(1000); // the idle work: skeletons, and the sections' code
  server.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("loading a page ahead", () => {
  it("waits until the pointer rests on a link, then asks once", async () => {
    fire("jobs", "pointerover");
    await wait(30);
    fire("ada", "pointerover"); // only passing over Jobs
    await wait(100);
    expect(loaded()).toEqual(["/in/ada"]);
    fire("ada", "pointerdown");
    await wait(100);
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("takes longer to believe a card, and ignores the card's own buttons", async () => {
    fire("like", "pointerover");
    await wait(500);
    expect(loaded()).toEqual([]);
    fire("text", "pointerover");
    await wait(100);
    expect(loaded()).toEqual([]);
    await wait(100);
    expect(loaded()).toEqual(["/dashboard/post/1"]);
  });

  it("asks for one skeleton per route when idle, and again once the router has dropped them", async () => {
    const idle = async () => {
      router.prefetch.mockClear();
      await act(async () => root.render(null));
      await act(async () => root.render(<Prefetch />));
      await wait(1000);
      return router.prefetch.mock.calls.flat();
    };
    vi.setSystemTime(Date.now() + 5 * 60_000);
    expect(await idle()).toEqual(["/dashboard/jobs", "/in/ada", "/dashboard/post/1"]);
    expect(await idle()).toEqual([]);
  });

  it("loads nothing when a touch turns into a scroll", async () => {
    fire("text", "pointerdown", "touch");
    await wait(20);
    fire("text", "pointercancel", "touch");
    await wait(500);
    expect(loaded()).toEqual([]);
  });

  it("leaves a click that came first to the router", async () => {
    for (const between of [0, 1]) {
      fire("jobs", "pointerdown");
      vi.advanceTimersByTime(between);
      fire("jobs", "click");
      await wait(100);
    }
    fire("jobs", "pointerdown"); // both in the same instant, as a trackpad tap can be
    fire("jobs", "click");
    await wait(100);
    expect(server).not.toHaveBeenCalled();
  });
});

describe("never showing an old page", () => {
  const rest = async () => {
    fire("ada", "pointerover");
    await wait(100);
    expect(loaded()).toEqual(["/in/ada"]);
  };

  it("drops loaded pages when something is changed, and loads none until it's saved", async () => {
    await rest();
    const saving = window.fetch("/dashboard", { method: "POST" });
    expect(loaded()).toEqual([]);
    fire("jobs", "pointerover");
    await wait(500);
    expect(loaded()).toEqual([]);
    answer(new Response());
    await saving;
    fire("ada", "pointerover");
    await wait(100);
    expect(loaded()).toEqual(["/in/ada"]);
  });

  it("drops them on a server push", async () => {
    await rest();
    router.push({ t: "notif" });
    expect(loaded()).toEqual([]);
  });

  it("drops one that's over 15 seconds old when you click", async () => {
    await rest();
    await wait(14_000);
    fire("ada", "click");
    expect(loaded()).toEqual(["/in/ada"]);
    await wait(2000);
    fire("ada", "click");
    expect(loaded()).toEqual([]);
  });

  it("drops pages the router kept from an earlier visit, but not skeletons", async () => {
    cache.set("/visited", { timestamp: Date.now(), snapshot: {} });
    cache.set("/skeleton", { cacheForNavigation: false, optimisticRouteShell: true, timestamp: Date.now() });
    fire("ada", "click");
    expect(loaded()).toEqual(["/skeleton"]);
  });
});
