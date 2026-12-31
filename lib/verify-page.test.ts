import { describe, expect, it } from "vitest";
import { assetsIn, verifyPage } from "@/worker/verify-page";

const base = { sitekey: "0xKEY", next: "/sign-in", theme: "none" } as const;

describe("verifyPage", () => {
  it("can't be broken out of through the address it returns to", () => {
    const html = verifyPage({ ...base, next: `/sign-in?x="><script>alert(1)</script>` });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("/sign-in?x=&#34;&#62;&#60;script&#62;");
  });

  it("follows the saved theme, or the OS", () => {
    expect(verifyPage({ ...base, theme: "light" })).toContain(`<html lang="en" data-theme="light">`);
    expect(verifyPage(base)).toContain(`<html lang="en">`);
  });

  it("stays small: no app bundle, under 7 KB before compression", () => {
    expect(verifyPage(base)).not.toContain("/_next/");
    expect(verifyPage(base).length).toBeLessThan(7000);
  });

  it("fetches the next page's files early, each with the right type", () => {
    const html = verifyPage({ ...base, warm: ["/_next/static/a.js", "/_next/static/b.css", "/_next/static/c.woff2"] });
    expect(html).toContain(`<link rel="prefetch" href="/_next/static/a.js" as="script" crossorigin>`);
    expect(html).toContain(`href="/_next/static/b.css" as="style"`);
    expect(html).toContain(`href="/_next/static/c.woff2" as="font"`);
  });
});

it("assetsIn lists our static files and clerk-js once each, and nothing else", () => {
  const html = `<link href="/_next/static/a.js"><script src="/_next/static/a.js"></script><link href="/_next/static/s.css">
    <script src="https://clerk.hire.test/npm/@clerk/clerk-js@6/dist/clerk.browser.js"></script>
    <link href="/logo.png"><script src="https://evil.test/x.js"></script>`;
  expect(assetsIn(html)).toEqual([
    "/_next/static/a.js",
    "/_next/static/s.css",
    "https://clerk.hire.test/npm/@clerk/clerk-js@6/dist/clerk.browser.js",
  ]);
});
