import { motionValue } from "motion/react";
import * as actions from "@/app/dashboard/actions";
import { playPost } from "@/lib/sfx";
import { liveToast, toast } from "./kit";
import type { Upload } from "./upload";

/** A composed post: `media` is either already stored (key) or still on its way (upload). */
type Outgoing = {
  body: string;
  media: { key?: string; upload?: Upload; alt: string }[];
  /** The link to show a preview card for. */
  link?: string;
  companyId?: string;
  open: (href: string) => void;
};

// Closing the tab would lose posts still on their way
let unsent = 0;
const warn = (e: BeforeUnloadEvent) => e.preventDefault();
function count(by: 1 | -1) {
  unsent += by;
  if (unsent) addEventListener("beforeunload", warn);
  else removeEventListener("beforeunload", warn);
}

/**
 * Sends a post in the background: the composer closes at once and people keep browsing while a toast shows the upload.
 * Lives outside React, so moving between pages doesn't interrupt it. The feed hears about the result as a "posted" event.
 */
export function sendPost(post: Outgoing) {
  const id = Math.random();
  const uploads = post.media.flatMap((m) => m.upload ?? []);
  const progress = motionValue(0);
  const tick = () => progress.set(uploads.reduce((sum, u) => sum + u.progress.get(), 0) / uploads.length);
  const unwatch = uploads.map((u) => u.progress.on("change", tick));
  let canceled = false;
  count(1);

  function settle() {
    liveToast(id, null);
    unwatch.forEach((off) => off());
    count(-1);
  }
  function discard() {
    canceled = true;
    uploads.forEach((u) => u.cancel());
    settle();
  }
  async function run(again = false) {
    if (uploads.length) tick();
    const show = (actions: { label: string; run: () => void }[]) =>
      liveToast(id, { text: "Sending post", progress: uploads.length ? progress : undefined, actions });
    // Text, or media that finished while you were typing, is usually done before a toast could be read
    const wait = again || uploads.some((u) => u.status !== "done") ? 0 : 400;
    const showing = setTimeout(() => show(uploads.length ? [{ label: "Cancel", run: discard }] : []), wait);
    try {
      const media = await Promise.all(
        post.media.map(async (m) => ({ key: m.key ?? (await m.upload!.key()), alt: m.alt })),
      );
      if (canceled) return;
      // Past the point of no return: no Cancel
      if (!wait) {
        clearTimeout(showing);
        show([]);
      }
      const res = await actions.createPost({ body: post.body, media, link: post.link, companyId: post.companyId });
      if ("error" in res) throw new Error(res.error);
      clearTimeout(showing);
      settle();
      window.dispatchEvent(new CustomEvent("posted", { detail: res.post }));
      playPost();
      const href = `/dashboard/post/${res.post.id}`;
      toast("Post published", undefined, { label: "See it", run: () => post.open(href) });
    } catch (e) {
      clearTimeout(showing);
      if (canceled) return;
      // Stays until answered, so a failure never loses what you wrote
      liveToast(id, {
        text: e instanceof Error && e.message ? e.message : "Couldn't publish your post",
        tone: "error",
        actions: [
          { label: "Try again", run: () => void run(true) },
          { label: "Discard", run: discard },
        ],
      });
    }
  }
  void run();
}
