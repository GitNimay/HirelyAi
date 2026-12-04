// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Count } from "./kit";
import { fmt } from "./ui";

// React only batches act() updates when it knows it's under test
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("fmt", () => {
  it("groups thousands the same way on the server and in the browser", () => {
    expect(fmt(0)).toBe("0");
    expect(fmt(999)).toBe("999");
    expect(fmt(18234)).toBe("18,234");
    expect(fmt(1_250_000)).toBe("1,250,000");
  });
});

describe("Count", () => {
  let box: HTMLDivElement;
  let root: Root;
  const show = (n: number, zero?: boolean) => act(() => root.render(<Count n={n} zero={zero} />));
  const digits = () => box.querySelector("span > span");

  beforeEach(() => {
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
  });
  afterEach(() => {
    act(() => root.unmount());
    box.remove();
  });

  it("renders still on first paint, grouped", async () => {
    await show(12345);
    expect(digits()?.textContent).toBe("12,345");
    expect(digits()?.className).toBe("");
  });

  it("rolls up when the number grows and down when it shrinks", async () => {
    await show(12);
    await show(13);
    expect(digits()?.className).toBe("count-up");
    await show(12);
    expect(digits()?.className).toBe("count-down");
  });

  it("hides zero but stays mounted, so the first like still rolls in", async () => {
    await show(0);
    expect(box.textContent).toBe("");
    await show(1);
    expect(digits()?.textContent).toBe("1");
    expect(digits()?.className).toBe("count-up");
  });

  it("shows zero when asked (profile stats)", async () => {
    await show(0, true);
    expect(digits()?.textContent).toBe("0");
  });
});
