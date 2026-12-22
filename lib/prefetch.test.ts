// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { aimedAt, appPath, routeOf } from "./prefetch";

const here = "https://hirely.test/dashboard?tab=following";

describe("appPath", () => {
  it("keeps pages of the signed-in app, with their query and without the hash", () => {
    expect(appPath("/dashboard/jobs?id=1#top", here)).toBe("/dashboard/jobs?id=1");
    expect(appPath("https://hirely.test/in/ada", here)).toBe("/in/ada");
    expect(appPath("/dashboard", here)).toBe("/dashboard");
  });

  it("leaves out the current page, other sites, public pages, files and nonsense", () => {
    for (const href of [
      "/dashboard?tab=following",
      "/dashboard?tab=following#main",
      "https://evil.test/dashboard",
      "/post/1",
      "/interview/x",
      "/api/media/a.png",
      "/internal",
      "mailto:a@b.c",
      "https://",
    ])
      expect(appPath(href, here), href).toBeNull();
  });
});

describe("routeOf", () => {
  it("groups the pages that share a skeleton", () => {
    expect(routeOf("/in/ada/about")).toBe(routeOf("/in/grace/about"));
    expect(routeOf("/in/ada")).not.toBe(routeOf("/in/ada/about"));
    expect(routeOf("/dashboard/post/1")).toBe(routeOf("/dashboard/post/2?x=1"));
    expect(routeOf("/dashboard/jobs/1/edit")).toBe(routeOf("/dashboard/jobs/2/edit"));
    expect(routeOf("/dashboard/jobs/post")).toBe("/dashboard/jobs/post");
    expect(routeOf("/dashboard/jobs?id=1")).toBe("/dashboard/jobs");
  });
});

describe("aimedAt", () => {
  const aim = (html: string) => {
    document.body.innerHTML = html;
    return aimedAt(document.querySelector("#x"))?.href ?? null;
  };

  it("finds the link or card under the pointer", () => {
    expect(aim('<a href="/in/ada"><b id="x">Ada</b></a>')).toBe("/in/ada");
    expect(aim('<article data-href="/dashboard/post/1"><p id="x">Hi</p></article>')).toBe("/dashboard/post/1");
    expect(aim('<article data-href="/p"><button data-href="/c" id="x">2</button></article>')).toBe("/c");
  });

  it("doesn't take a card's own controls, links that open elsewhere or plain text for the card", () => {
    expect(aim('<article data-href="/p"><button id="x">Like</button></article>')).toBeNull();
    expect(aim('<article data-href="/p"><a href="/x.png" target="_blank"><img id="x"></a></article>')).toBeNull();
    expect(aim('<a href="/cv.pdf" download id="x">CV</a>')).toBeNull();
    expect(aim('<a href="/dashboard/jobs?id=1" data-in-place id="x">Job</a>')).toBeNull();
    expect(aim('<p id="x">Hi</p>')).toBeNull();
    expect(aimedAt(null)).toBeNull();
  });
});
