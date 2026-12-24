import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/link/route";
import { createPost, editPost } from "@/app/dashboard/actions";
import { getFeed } from "@/lib/feed";
import { newKey } from "@/lib/media";
import { broadcast } from "@/lib/realtime";
import { iconKey, imageKey } from "@/lib/unfurl";
import { follow, uid, user } from "./factories";
import { putMedia, rateLimit, signIn } from "./helpers";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ sendEach: vi.fn(), sendTo: vi.fn(), broadcast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

/** A site whose card and logo we already have, so nothing here goes to the network (tests/integration/unfurl.test.ts does). */
async function site() {
  const host = `${uid("s").replace("_", "")}.com`;
  const [url, image] = [`https://${host}/`, crypto.randomUUID()];
  await env.DB.prepare(
    "INSERT INTO link_previews (url, title, description, image_key, fetched_at) VALUES (?, 'Title', 'About', ?, ?)",
  )
    .bind(url, imageKey(image), Date.now())
    .run();
  await putMedia(iconKey(host), "x", "logo");
  await putMedia(imageKey(image), "x", "picture");
  return { url, host, image, card: { url, title: "Title", description: "About", image: `/api/link?image=${image}` } };
}

async function author() {
  const me = await user();
  signIn(me);
  rateLimit("WRITE_LIMIT");
  return me;
}

describe("a post's card", () => {
  it("shows for everyone who sees the post", async () => {
    const [me, reader, s] = [await author(), await user(), await site()];
    await follow(reader, me);
    expect(await createPost({ body: `Look: ${s.url}`, media: [], link: s.url })).toMatchObject({
      post: { link: s.card },
    });
    expect((await getFeed(reader, "following")).posts[0].link).toEqual(s.card);
  });

  it("is left out when removed or when the link isn't in the text, and shows next to photos", async () => {
    const [me, s] = [await author(), await site()];
    const photo = newKey("posts", me, "png");
    await putMedia(photo, me);
    for (const input of [
      { body: s.url, media: [] },
      { body: "no link here", media: [], link: s.url },
    ])
      expect(await createPost(input)).toMatchObject({ post: { link: null } });
    expect(await createPost({ body: s.url, media: [{ key: photo }], link: s.url })).toMatchObject({
      post: { link: s.card },
    });
  });

  it("can be removed and brought back by editing, live for everyone", async () => {
    await author();
    const s = await site();
    const made = await createPost({ body: s.url, media: [], link: s.url });
    const id = "post" in made ? made.post.id : "";
    expect(await editPost(id, { body: s.url, media: [] })).toMatchObject({ link: null });
    expect(await editPost(id, { body: s.url, media: [], link: s.url })).toMatchObject({ link: s.card });
    expect(broadcast).toHaveBeenLastCalledWith(expect.objectContaining({ t: "edit", link: s.card }));
  });
});

describe("/api/link", () => {
  const ask = (body: string) => POST(new Request("https://x.test/api/link", { method: "POST", body }));
  const get = (query: string) => GET(new Request(`https://x.test/api/link?${query}`));

  it("previews links for signed-in members, within the rate limit", async () => {
    const s = await site();
    signIn(null);
    expect((await ask(JSON.stringify({ url: s.url }))).status).toBe(401);
    signIn(await user());
    rateLimit("WRITE_LIMIT", false);
    expect((await ask(JSON.stringify({ url: s.url }))).status).toBe(429);
    rateLimit("WRITE_LIMIT");
    expect(await (await ask(JSON.stringify({ url: s.url }))).json()).toEqual({ card: s.card });
    for (const bad of ["", "null", '{"url":1}', '{"url":"http://127.0.0.1/"}'])
      expect(await (await ask(bad)).json()).toEqual({ card: null });
  });

  it("serves pictures and logos to anyone, unable to run as a page", async () => {
    const s = await site();
    const picture = await get(`image=${s.image}`);
    expect(await picture.text()).toBe("picture");
    const logo = await get(`icon=${s.host}`);
    expect(await logo.text()).toBe("logo");
    for (const res of [picture, logo]) {
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("answers a globe for a logo we don't have, and nothing outside previews", async () => {
    const globe = await get("icon=unknown.com");
    expect(globe.headers.get("content-type")).toBe("image/svg+xml");
    expect(globe.headers.get("cache-control")).toBe("public, max-age=300");
    await putMedia("resumes/u/secret.pdf", "u");
    for (const q of ["image=../resumes/u/secret.pdf", "image=icons/a.com", `image=${crypto.randomUUID()}`])
      expect((await get(q)).status).toBe(404);
    expect(await (await get("icon=../../resumes/u/secret.pdf")).text()).toContain("<svg");
  });
});
