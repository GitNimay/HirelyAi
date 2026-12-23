// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ask, Feedback, Modal, toast } from "./kit";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// happy-dom rejects a canceled animation; the logic under test doesn't need them
MotionGlobalConfig.skipAnimations = true;

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
});

describe("toast", () => {
  const counting = () => box.querySelectorAll(".toast-drain").length;
  // What the browser fires as the pointer moves on and off; React builds enter/leave from over/out
  const point = (type: "pointerover" | "pointerout") =>
    act(() => box.querySelector(".toast-drain")!.parentElement!.dispatchEvent(new Event(type, { bubbles: true })));

  it("waits while the pointer is on it, then finishes the time it had left", async () => {
    vi.useFakeTimers();
    act(() => root.render(<Feedback />));
    act(() => toast("Saved"));
    act(() => vi.advanceTimersByTime(3000));
    point("pointerover");
    act(() => vi.advanceTimersByTime(10_000));
    expect(box.querySelector<HTMLElement>(".toast-drain")!.style.animationPlayState).toBe("paused");
    point("pointerout");
    act(() => vi.advanceTimersByTime(900));
    expect(counting()).toBe(1);
    // Past the 1s it had left, plus its exit animation
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(counting()).toBe(0);
  });

  it("marks a failure with an icon, not only with red", () => {
    act(() => root.render(<Feedback />));
    act(() => toast("Saved"));
    expect(box.querySelector("[role=status] svg")).toBeNull();
    act(() => toast("Couldn't save", "error"));
    expect(box.querySelector("[role=status] svg")).not.toBeNull();
  });
});

describe("Modal", () => {
  const escape = () =>
    act(() => box.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })) as unknown as void);

  it("stays open when its owner refuses to close (a save in progress)", () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <Modal title="Busy" onClose={onClose}>
          <input type="file" />
        </Modal>,
      ),
    );
    escape();
    expect(onClose).toHaveBeenCalledOnce();
    expect(box.querySelector("dialog")!.open).toBe(true);
    // A dismissed file picker sends its own `cancel` up through the dialog
    act(() => void box.querySelector("input")!.dispatchEvent(new Event("cancel", { bubbles: true })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("answers no to a confirm on Escape and takes the dialog away", async () => {
    act(() => root.render(<Feedback />));
    let answer!: Promise<boolean>;
    act(() => void (answer = ask({ title: "Delete?", confirm: "Delete", danger: true })));
    escape();
    expect(await answer).toBe(false);
    await act(async () => {});
    expect(box.querySelector("dialog")).toBeNull();
  });
});
