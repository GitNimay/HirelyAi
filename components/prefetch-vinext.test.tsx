// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { consumePrefetchResponseForNavigation, getPrefetchCache } from "vinext/shims/app-router-navigation";

/**
 * <Prefetch> against the real vinext cache (components/prefetch.test.tsx fakes it). These functions are vinext's own,
 * not a public API: if an upgrade changes how they behave, this fails instead of the app quietly showing old pages.
 */
const push = vi.hoisted(() => ({ now: (() => {}) as (e: unknown) => void }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ prefetch() {} }) }));
vi.mock("./use-realtime", () => ({
  onPush: (h: (e: unknown) => void) => {
    push.now = h;
    return () => {};
  },
}));
import { Prefetch } from "./prefetch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let version = 0;
const server = vi.fn(async (url: unknown) => {
  // Only Ada's page counts: the idle load of /sections can land at any time
  if (String(url).includes("/in/ada")) version++;
  const res = new Response(`page v${version}`, { headers: { "content-type": "text/x-component" } });
  Object.defineProperty(res, "url", { value: new URL(String(url), location.href).href });
  return res;
});
window.fetch = server as unknown as typeof fetch; // <Prefetch> wraps it once, for good

const fire = (type: string) =>
  document
    .querySelector("#ada")!
    .dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType: "mouse", button: 0 }));
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const asked = () => server.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/in/ada"));
/** Aims at the link and waits for the page. vinext hashes the URL with real crypto, which fake timers don't wait for. */
const loadAhead = async (type: string) => {
  const before = asked().length;
  fire(type);
  await vi.waitFor(() => expect(asked()).toHaveLength(before + 1));
  await vi.waitFor(() => expect([...getPrefetchCache().values()].at(-1)?.outcome).toBe("cache-seeded"));
};
/** What the router gets from its cache when you click: the page, or null and it asks the server. */
const onClick = async () => {
  fire("click");
  const hit = await consumePrefetchResponseForNavigation(asked().at(-1)!);
  return hit && new TextDecoder().decode(hit.buffer);
};

let root: Root;
beforeEach(async () => {
  vi.useFakeTimers();
  getPrefetchCache().clear();
  window.location.href = "https://hirely.test/dashboard";
  document.body.innerHTML = `<a id="ada" href="/in/ada">Ada</a><div id="app"></div>`;
  root = createRoot(document.querySelector("#app")!);
  await act(async () => root.render(<Prefetch />));
  await wait(1000);
  server.mockClear();
  version = 0;
  await loadAhead("pointerover");
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

it("hands the page loaded ahead to the router, once", async () => {
  expect(await onClick()).toBe("page v1");
  expect(await onClick()).toBeNull();
});

it("keeps a page from the router after a push, a write or 15 seconds", async () => {
  push.now({ t: "notif" });
  expect(await onClick()).toBeNull();

  await loadAhead("pointerdown");
  await window.fetch("/dashboard", { method: "POST" });
  expect(await onClick()).toBeNull();

  await loadAhead("pointerdown");
  await wait(16_000);
  expect(await onClick()).toBeNull();
});
