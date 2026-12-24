import { describe, expect, it } from "vitest";
import { cardUrl, findLinks, linkHost, linkUrl, previewUrl, shortLink } from "./links";

describe("findLinks", () => {
  it.each([
    ["check it here : https://ascii-cloud.vercel.app/", ["https://ascii-cloud.vercel.app/"]],
    ["here:https://a.com/x", ["https://a.com/x"]],
    ["www.a.com and HTTP://B.com", ["https://www.a.com/", "http://b.com/"]],
    ["(see https://a.com/b).", ["https://a.com/b"]],
    ["https://en.wikipedia.org/wiki/Rust_(language), ok?", ["https://en.wikipedia.org/wiki/Rust_(language)"]],
    ["Node.js, a@www.a.com and xhttps://a.com", []],
    ["https://google.com@evil.com http://localhost:3000 http://127.0.0.1 http://2130706433 http://[::1]/", []],
    ["https:// www. https://a", []],
  ])("in %j", (text, urls) => {
    const found = findLinks(text);
    expect(found.map((l) => l.url)).toEqual(urls);
    for (const l of found) expect(text.slice(l.index, l.index + l.text.length)).toBe(l.text);
  });

  it("stays fast on a post made of brackets", () => {
    const start = performance.now();
    findLinks(`https://a.com/${")".repeat(3000)}`);
    findLinks("https://".repeat(400));
    expect(performance.now() - start).toBeLessThan(100);
  });
});

it("only accepts web addresses", () => {
  expect(linkUrl("javascript:alert(1)//a.com")).toBeNull();
  expect(linkUrl("ftp://a.com")).toBeNull();
  expect(linkUrl(`https://a.com/${"x".repeat(2048)}`)).toBeNull();
});

it("previews the first link, without its fragment", () => {
  expect(previewUrl("a https://a.com/#top https://b.com")).toBe("https://a.com/");
  expect(previewUrl("none")).toBeNull();
  expect(cardUrl("nope")).toBeNull();
});

describe("shortLink", () => {
  it.each([
    ["https://ascii-cloud.vercel.app/", "ascii-cloud.vercel.app"],
    ["https://www.github.com/vercel/next.js", "github.com/vercel/next.js"],
    ["https://www.youtube.com/watch?v=abc", "youtube.com/watch…"],
    ["https://a.com/a-very-long-path/that-goes-on", "a.com/a-very-long-path/that-…"],
  ])("%s → %s", (url, short) => expect(shortLink(url)).toBe(short));

  it("never cuts the host, which says where the link goes", () => {
    const host = `paypal.com.${"a".repeat(40)}.evil.com`;
    expect(shortLink(`https://${host}/login`)).toBe(`${host}/login`);
    expect(linkHost("https://www.a.com/x")).toBe("a.com");
  });
});
