import { describe, expect, it } from "vitest";
import { pickActive } from "./feed-video";

describe("pickActive", () => {
  it("plays the most visible video at least half on screen", () => {
    expect(
      pickActive(
        new Map([
          ["a", 0.6],
          ["b", 0.9],
          ["c", 0.2],
        ]),
        null,
      ),
    ).toBe("b");
  });

  it("plays nothing when no video is half on screen", () => {
    expect(
      pickActive(
        new Map([
          ["a", 0.4],
          ["b", 0],
        ]),
        "a",
      ),
    ).toBeNull();
  });

  it("keeps the current video on a tie so playback doesn't hop", () => {
    expect(
      pickActive(
        new Map([
          ["a", 1],
          ["b", 1],
        ]),
        "b",
      ),
    ).toBe("b");
  });

  it("switches once another video is clearly more visible", () => {
    expect(
      pickActive(
        new Map([
          ["a", 0.5],
          ["b", 0.75],
        ]),
        "a",
      ),
    ).toBe("b");
  });
});
