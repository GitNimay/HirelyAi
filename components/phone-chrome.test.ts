// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { PhoneChrome } from "./phone-chrome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let phone = true;
let root: Root;
let host: HTMLElement;
const chrome = () => document.documentElement.dataset.chrome;

/** One scroll event at offset `y`, with its animation frame run. */
async function scrollTo(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
  await act(async () => {
    window.dispatchEvent(new Event("scroll"));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  });
}

beforeEach(async () => {
  phone = true;
  nav.pathname = "/dashboard";
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        return query === "(width < 40rem)" ? phone : false;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  Object.defineProperty(document.documentElement, "scrollHeight", { value: 10_000, configurable: true });
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(PhoneChrome)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("PhoneChrome", () => {
  it("hides the app bar while scrolling down and brings it back on scroll up", async () => {
    expect(chrome()).toBeUndefined();
    await scrollTo(300);
    await scrollTo(600);
    expect(chrome()).toBe("hidden");
    await scrollTo(560);
    expect(chrome()).toBeUndefined();
  });

  it("leaves tablets and desktops alone", async () => {
    phone = false;
    await scrollTo(300);
    await scrollTo(900);
    expect(chrome()).toBeUndefined();
  });

  it("shows the bars again on a new page", async () => {
    await scrollTo(300);
    await scrollTo(900);
    expect(chrome()).toBe("hidden");
    nav.pathname = "/dashboard/network";
    await act(async () => root.render(createElement(PhoneChrome)));
    expect(chrome()).toBeUndefined();
  });

  it("cleans up when the shell unmounts", async () => {
    await scrollTo(300);
    await scrollTo(900);
    await act(async () => root.unmount());
    expect(chrome()).toBeUndefined();
    root = createRoot(host); // afterEach unmounts again
  });
});
