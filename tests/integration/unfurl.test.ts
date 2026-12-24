import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from "miniflare";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

// lib/unfurl.ts needs HTMLRewriter, which only exists in the Workers runtime, so it runs in a real workerd here. The
// internet is a table of pages, and `asked` records every address the Worker tried to reach.

const DAY = 86_400_000;
const PNG = new Uint8Array([137, 80, 78, 71]);
type Reply = { status?: number; type?: string; body?: string | Uint8Array; headers?: Record<string, string> };
let web: Record<string, Reply> = {};
let asked: string[] = [];
let mf: Miniflare;

const html = (head: string, body = ""): Reply => ({
  type: "text/html; charset=utf-8",
  body: `<!doctype html><html><head>${head}</head><body>${body}</body></html>`,
});
const png: Reply = { type: "image/png", body: PNG };
const to = (Location: string): Reply => ({ status: 302, headers: { Location } });

beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `import { saveLogos, unfurl } from "./lib/unfurl";
        export default { async fetch(req) {
          // Our own pages, as the app would answer them
          if (new URL(req.url).hostname === "hire.example.in") return req.url.endsWith("/post/1")
            ? new Response('<title>Our post</title><meta property="og:image" content="/og.png"><link rel="icon" href="/logo.png">', { headers: { "Content-Type": "text/html" } })
            : new Response("Not found", { status: 404 });
          const { url, text } = await req.json();
          if (text) saveLogos(text);
          return Response.json(url ? await unfurl(url, "user_1") : null);
        } }`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    external: ["cloudflare:workers"],
  });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: outputFiles[0].text,
      compatibilityDate: "2026-09-26",
      compatibilityFlags: ["nodejs_compat"],
      bindings: { APP_URL: "https://hire.example.in", TURNSTILE_HOSTNAMES: "hire.example.in,www.hire.example.in" },
      serviceBindings: {
        ASSETS: (req: { url: string }) =>
          /\/(og|logo)\.png$/.test(req.url)
            ? new MfResponse(PNG, { headers: { "Content-Type": "image/png" } })
            : new MfResponse("", { status: 404 }),
      },
      d1Databases: ["DB"],
      r2Buckets: ["MEDIA"],
      outboundService(req) {
        asked.push(req.url);
        const r = web[req.url] ?? { status: 404, body: "" };
        return new MfResponse(r.body ?? "", {
          status: r.status ?? 200,
          headers: { ...(r.type ? { "Content-Type": r.type } : {}), ...r.headers },
        });
      },
    }),
  );
  const db = await mf.getD1Database("DB");
  for (const f of ["0028_upload_usage", "0029_link_previews"])
    for (const sql of readFileSync(`migrations/${f}.sql`, "utf8")
      .replace(/--.*$/gm, "")
      .split(";")
      .filter((s) => s.trim() && !s.includes("ALTER TABLE posts")))
      await db.prepare(sql).run();
});
afterAll(() => mf?.dispose());
beforeEach(() => {
  web = {};
  asked = [];
});

const call = async (body: object) =>
  (await mf.dispatchFetch("http://x/", { method: "POST", body: JSON.stringify(body) })).json() as Promise<{
    url: string;
    title: string;
    description: string | null;
    image: string | null;
  } | null>;
const unfurl = (url: string) => call({ url });
const stored = async (key: string) => {
  const obj = await ((await mf.getR2Bucket("MEDIA")) as unknown as R2Bucket).head(key);
  return obj && { type: obj.httpMetadata?.contentType, size: obj.size };
};
const age = async (url: string, days: number) =>
  (await mf.getD1Database("DB"))
    .prepare("UPDATE link_previews SET fetched_at = ? WHERE url = ?")
    .bind(Date.now() - days * DAY, url)
    .run();

it("reads the card, and keeps its own copy of the image and logo", async () => {
  web["https://a.com/"] = html(`<title>Fallback</title>
    <meta property="og:title" content="Tom &amp; Jerry&#39;s   &#x1F431; > dogs">
    <meta name="description" content="About us">
    <meta property="og:image" content="/og.png?a=1&amp;b=2">
    <link rel="icon" sizes="16x16" href="/tiny.png"><link rel="shortcut icon" sizes="48x48" href="/logo.png">`);
  web["https://a.com/og.png?a=1&b=2"] = png;
  web["https://a.com/logo.png"] = png;

  const card = await unfurl("https://a.com#top");
  expect(card).toMatchObject({ url: "https://a.com/", title: "Tom & Jerry's 🐱 > dogs", description: "About us" });
  const id = card!.image!.match(/^\/api\/link\?image=([0-9a-f-]{36})$/)![1];
  expect(await stored(`links/${id}`)).toEqual({ type: "image/png", size: 4 });
  expect(await stored("links/icons/a.com")).toEqual({ type: "image/png", size: 4 });
  expect(asked).not.toContain("https://a.com/tiny.png");

  asked = [];
  expect(await unfurl("https://a.com/")).toEqual(card);
  expect(asked).toEqual([]); // the next person to paste it costs the site nothing
});

it("reads a logo inlined in the page, and tags after a megabyte of scripts", async () => {
  web["https://inline.com/"] = html(`<script>${"x".repeat(1_000_000)}</script><title>Inline</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27/%3E" />`);
  expect(await unfurl("https://inline.com/")).toMatchObject({ title: "Inline", image: null });
  expect(await stored("links/icons/inline.com")).toMatchObject({ type: "image/svg+xml" });
});

it("ignores what the page's body says", async () => {
  web["https://ugc.com/"] = html(
    "<title>Forum</title>",
    `<svg><title>Icon</title></svg><meta property="og:title" content="Hacked"><link rel="icon" href="/evil.png">`,
  );
  expect(await unfurl("https://ugc.com/")).toMatchObject({ title: "Forum" });
  expect(asked).not.toContain("https://ugc.com/evil.png");
});

it("follows redirects, but gives a short link's host its own logo, not the target's", async () => {
  web["https://bit.ly/x"] = to("https://target.com/");
  web["https://target.com/"] = html(`<title>Target</title><link rel="icon" href="/t.png">`);
  web["https://target.com/t.png"] = png;
  expect(await unfurl("https://bit.ly/x")).toMatchObject({ url: "https://bit.ly/x", title: "Target" });
  expect(await stored("links/icons/bit.ly")).toBeNull();
  expect(asked).toContain("https://bit.ly/favicon.ico");
});

it.each([
  "http://127.0.0.1/",
  "http://169.254.169.254/latest/meta-data",
  "http://[::1]/",
  "http://localhost/",
  "https://internal.com:8080/",
  "https://user:pw@internal.com/",
  "https://hire.example.in:8443/",
  "https://example.in/",
  "https://clerk.example.in/",
  "file:///etc/passwd",
])("never fetches %s: pasted, redirected to, or as an image", async (bad) => {
  const host = `r${asked.length}${bad.replace(/\W/g, "")}.com`.toLowerCase();
  web[`https://${host}/`] = to(bad);
  web[`https://${host}/page`] = html(`<title>Page</title><meta property="og:image" content="${bad}">`);
  expect(await unfurl(bad)).toBeNull();
  expect(await unfurl(`https://${host}/`)).toBeNull();
  expect(await unfurl(`https://${host}/page`)).toMatchObject({ title: "Page", image: null });
  expect(asked.filter((u) => new URL(u).hostname !== host)).toEqual([]);
});

it("reads our own pages from this Worker, not over the network", async () => {
  const card = await unfurl("https://hire.example.in/post/1");
  expect(card).toMatchObject({ title: "Our post", image: expect.stringContaining("/api/link?image=") });
  expect(await stored("links/icons/hire.example.in")).toMatchObject({ type: "image/png" });
  expect(await unfurl("https://hire.example.in/gone")).toBeNull();
  expect(asked).toEqual([]);
});

it("gives up on a redirect loop", async () => {
  web["https://loop.com/"] = to("https://loop.com/");
  expect(await unfurl("https://loop.com/")).toBeNull();
  expect(asked.filter((u) => u === "https://loop.com/").length).toBeLessThan(10);
});

it("refuses images that are too big or not images, and pages that aren't HTML", async () => {
  web["https://big.com/"] = html(`<title>Big</title><meta property="og:image" content="/big.png">`);
  web["https://big.com/big.png"] = { type: "image/png", body: new Uint8Array(5 * 1024 * 1024 + 1) };
  web["https://svg.com/"] = html(`<title>Svg</title><meta property="og:image" content="/x.svg">`);
  web["https://svg.com/x.svg"] = { type: "image/svg+xml", body: "<svg/>" };
  web["https://a.com/file.pdf"] = { type: "application/pdf", body: "%PDF" };
  expect(await unfurl("https://big.com/")).toMatchObject({ title: "Big", image: null });
  expect(await unfurl("https://svg.com/")).toMatchObject({ title: "Svg", image: null });
  expect(await unfurl("https://a.com/file.pdf")).toBeNull();
});

it("refreshes a week-old card, and keeps it when the site is down", async () => {
  const url = "https://news.com/";
  web[url] = html(`<title>Old</title><meta property="og:image" content="/i.png">`);
  web[`${url}i.png`] = png;
  const first = await unfurl(url);
  await age(url, 8);
  web[url] = { status: 503, body: "" };
  expect(await unfurl(url)).toEqual(first);

  web[url] = html(`<title>New</title><meta property="og:image" content="/i.png">`);
  const second = await unfurl(url);
  expect(second!.title).toBe("New");
  expect(second!.image).not.toBe(first!.image);
  expect(await stored(`links/${first!.image!.split("=")[1]}`)).toBeNull();
});

it("fetches logos for every site a text links to, even ones that turn bots away", async () => {
  web["https://one.com/favicon.ico"] = { type: "image/x-icon", body: PNG };
  web["https://www.two.com/"] = { status: 403, body: "no" };
  web["https://www.two.com/favicon.ico"] = png;
  await call({ text: "https://one.com/a and www.two.com" });
  await expect.poll(() => stored("links/icons/one.com")).toMatchObject({ type: "image/x-icon" });
  await expect.poll(() => stored("links/icons/two.com")).toMatchObject({ type: "image/png" });
});
