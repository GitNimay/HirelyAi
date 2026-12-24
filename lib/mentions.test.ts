import { describe, expect, it } from "vitest";
import { MAX_MENTIONS, mentionedHandles, splitMentions } from "./mentions";

describe("mentionedHandles", () => {
  it.each([
    ["Thanks @ada-lovelace!", ["ada-lovelace"]],
    ["@Bo and @ada, and @bo again", ["bo", "ada"]],
    ["(@cy) @dee.", ["cy", "dee"]],
    ["mail me at ada@example.com", []],
    ["see https://x.com/@ada", []],
    ["see https://x.com/?to=@ada and @bo", ["bo"]],
    ["@@ada @-bad @trailing-", []],
    ["", []],
  ])("finds the handles in %j", (text, handles) => {
    expect(mentionedHandles(text)).toEqual(handles);
  });

  it("caps how many people one text can notify", () => {
    const text = Array.from({ length: 30 }, (_, i) => `@user${i}`).join(" ");
    expect(mentionedHandles(text)).toHaveLength(MAX_MENTIONS);
  });
});

describe("splitMentions", () => {
  it("cuts text into plain runs and mentions that join back to the input", () => {
    const text = "Hi @Ada, meet @bo-1. Email ada@x.io";
    const pieces = splitMentions(text);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
    expect(pieces.filter((p) => p.t === "mention")).toEqual([
      { t: "mention", text: "@Ada", handle: "ada" },
      { t: "mention", text: "@bo-1", handle: "bo-1" },
    ]);
  });

  it("keeps a link whole, with the mentions around it", () => {
    const text = "@ada check it here : https://ascii-cloud.vercel.app/, @bo";
    const pieces = splitMentions(text);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
    expect(pieces.map((p) => p.t)).toEqual(["mention", "text", "link", "text", "mention"]);
  });

  it("returns plain text untouched", () => {
    expect(splitMentions("no mentions")).toEqual([{ t: "text", text: "no mentions" }]);
  });
});
