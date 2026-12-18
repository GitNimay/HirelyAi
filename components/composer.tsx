"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import * as actions from "@/app/dashboard/actions";
import type { MediaInput } from "@/app/dashboard/actions";
import type { FeedPost } from "@/lib/feed";
import { FluidList } from "@/lib/fluid-hover";
import { isVideo, MAX_ALT_CHARS, MAX_IMAGES, MAX_POST_CHARS, maxBytes, MEDIA_TYPES } from "@/lib/media";
import { playPost, unlockSfx } from "@/lib/sfx";
import { cn } from "@/lib/utils";
import { Modal, toast } from "./kit";
import { Avatar, btnGhost, btnPrimary, CompanyLogo, Icon, icons } from "./ui";

type Viewer = { id: string; name: string; imageUrl?: string };

/** A company page's Posts tab for its admins: the composer posts as the company. */
export type AsCompany = { id: string; name: string; logoUrl: string | null };

const iconBtn =
  "flex h-8 min-h-10 sm:min-h-0 items-center gap-1.5 rounded-md px-2 text-sm text-muted transition-[background-color,color,transform,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] relative hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-safe:active:scale-[0.94]";
const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong");
const mediaUrl = (key: string) => `/api/media/${key}`;

/** A post's media while composing or editing: already-stored files (key) plus new local files (file), each with alt text. */
type DraftItem = { key?: string; file?: File; type: string; url: string; alt: string };

export function useMediaDraft(initial: FeedPost["media"] = []) {
  const [items, setItems] = useState<DraftItem[]>(() =>
    initial.map((m) => ({ ...m, alt: m.alt ?? "", url: mediaUrl(m.key) })),
  );
  const [error, setError] = useState("");

  function add(list: FileList | null) {
    const picked = Array.from(list ?? []);
    const types = [...items.map((i) => i.type), ...picked.map((f) => f.type)];
    const videos = types.filter(isVideo).length;
    const bad = picked.find((f) => !MEDIA_TYPES[f.type]);
    const big = picked.find((f) => f.size > maxBytes(f.type));
    if (bad) setError("Only JPEG, PNG, WebP, GIF, MP4 and WebM are supported");
    else if (big) setError(`${big.name} is too large (max ${maxBytes(big.type) / 1024 / 1024} MB)`);
    else if (videos > 1 || (videos && types.length > 1) || types.length > MAX_IMAGES)
      setError(`Add up to ${MAX_IMAGES} images or 1 video`);
    else {
      setError("");
      setItems((xs) => [
        ...xs,
        ...picked.map((file) => ({ file, type: file.type, url: URL.createObjectURL(file), alt: "" })),
      ]);
    }
  }

  function remove(i: number) {
    if (items[i].file) URL.revokeObjectURL(items[i].url);
    setItems((xs) => xs.filter((_, j) => j !== i));
  }

  const setAlt = (i: number, alt: string) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, alt } : x)));

  /** Upload new files (in order) and return the post's media: keys plus descriptions. */
  async function upload(): Promise<MediaInput[]> {
    const out: MediaInput[] = [];
    for (const it of items) {
      if (it.key) {
        out.push({ key: it.key, alt: it.alt });
        continue;
      }
      const res = await fetch("/api/uploads", { method: "PUT", headers: { "Content-Type": it.type }, body: it.file });
      const json = (await res.json()) as { key?: string; error?: string };
      if (!res.ok || !json.key) throw new Error(json.error || "Upload failed");
      out.push({ key: json.key, alt: it.alt });
    }
    return out;
  }

  function clear() {
    items.forEach((i) => i.file && URL.revokeObjectURL(i.url));
    setItems([]);
  }

  return { items, error, setError, add, remove, setAlt, upload, clear, hasNew: items.some((i) => i.file) };
}

type MediaDraft = ReturnType<typeof useMediaDraft>;

export function MediaPreviews({ draft, disabled }: { draft: MediaDraft; disabled: boolean }) {
  const { items } = draft;
  const [describing, setDescribing] = useState<number | null>(null);
  if (items.length === 0) return null;
  return (
    <div className={`mt-2 grid gap-2 ${items.length > 1 ? "grid-cols-2" : ""}`}>
      {items.map((it, i) => (
        <div key={it.url} className="relative overflow-hidden rounded-xl border border-border bg-surface">
          {isVideo(it.type) ? (
            <video src={it.url} controls preload="metadata" className="max-h-[360px] w-full bg-black" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- blob preview or auth-gated R2 media
            <img
              src={it.url}
              alt={it.alt}
              className={`w-full object-cover ${items.length > 1 ? "aspect-square" : "max-h-[360px]"}`}
            />
          )}
          <button
            type="button"
            aria-label="Remove"
            onClick={() => draft.remove(i)}
            disabled={disabled}
            className="absolute right-2 top-2 min-h-10 min-w-10 rounded-md bg-black/70 p-1.5 text-white hover:bg-black sm:min-h-0 sm:min-w-0"
          >
            <Icon d={icons.close} size={14} />
          </button>
          {!isVideo(it.type) && (
            // X-style "ALT" chip: describes the image for people using screen readers
            <button
              type="button"
              disabled={disabled}
              onClick={() => setDescribing(i)}
              aria-label={it.alt ? `Edit image description: ${it.alt}` : "Add image description"}
              className="absolute bottom-2 left-2 inline-flex h-6 min-h-10 items-center gap-1 rounded-md bg-black/70 px-2 text-xs font-medium text-white hover:bg-black sm:min-h-0"
            >
              {it.alt && <Icon d={icons.check} size={12} />}
              ALT
            </button>
          )}
        </div>
      ))}
      {describing !== null && items[describing] && (
        <AltDialog
          url={items[describing].url}
          initial={items[describing].alt}
          onSave={(alt) => draft.setAlt(describing, alt)}
          onClose={() => setDescribing(null)}
        />
      )}
    </div>
  );
}

function AltDialog({
  url,
  initial,
  onSave,
  onClose,
}: {
  url: string;
  initial: string;
  onSave: (alt: string) => void;
  onClose: () => void;
}) {
  const [alt, setAlt] = useState(initial);
  return (
    <Modal title="Image description" onClose={onClose}>
      <form
        className="space-y-4 px-6 pb-6 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(alt.trim());
          onClose();
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- blob preview or auth-gated R2 media */}
        <img src={url} alt="" className="max-h-56 w-full rounded-xl border border-border bg-surface object-contain" />
        <label className="block space-y-1.5">
          <span className="flex items-baseline justify-between text-sm font-medium">
            Description
            <span className="text-xs font-normal tabular-nums text-muted">
              {alt.length}/{MAX_ALT_CHARS}
            </span>
          </span>
          <textarea
            data-autofocus
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            maxLength={MAX_ALT_CHARS}
            rows={3}
            placeholder="What's in this image? For people using screen readers."
            className="w-full resize-none rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover bg-surface px-3 py-2 text-sm font-medium leading-relaxed outline-none placeholder:text-muted focus:border-ring"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={`${btnGhost} min-h-10 sm:min-h-0`} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`${btnPrimary} min-h-10 sm:min-h-0`}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function MediaButtons({ draft, disabled }: { draft: MediaDraft; disabled: boolean }) {
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const { items } = draft;
  const hasVideo = items.some((i) => isVideo(i.type));
  return (
    <FluidList as="div" axis="x" selector="button" highlight="rounded-md bg-surface" className="flex gap-1">
      <input
        ref={imageInput}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => (draft.add(e.target.files), (e.target.value = ""))}
      />
      <input
        ref={videoInput}
        type="file"
        hidden
        accept="video/mp4,video/webm"
        onChange={(e) => (draft.add(e.target.files), (e.target.value = ""))}
      />
      <button
        type="button"
        className={iconBtn}
        disabled={disabled || hasVideo || items.length >= MAX_IMAGES}
        onClick={() => imageInput.current?.click()}
      >
        <Icon d={icons.photo} size={16} />
        <span className="hidden sm:inline">Photo</span>
      </button>
      <button
        type="button"
        className={iconBtn}
        disabled={disabled || items.length > 0}
        onClick={() => videoInput.current?.click()}
      >
        <Icon d={icons.video} size={16} />
        <span className="hidden sm:inline">Video</span>
      </button>
    </FluidList>
  );
}

export function Composer({
  viewer,
  company,
  onPosted,
}: {
  viewer: Viewer;
  company?: AsCompany;
  onPosted: (p: FeedPost) => void;
}) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const media = useMediaDraft();
  const router = useRouter();

  async function submit() {
    unlockSfx(); // upload can outlast the click's audio permission
    setBusy(true);
    media.setError("");
    try {
      const res = await actions.createPost({ body, media: await media.upload(), companyId: company?.id });
      if ("error" in res) throw new Error(res.error);
      media.clear();
      setBody("");
      onPosted(res.post);
      playPost();
      const href = `/dashboard/post/${res.post.id}`;
      toast("Post published", undefined, { label: "See it", run: () => router.push(href) });
    } catch (e) {
      media.setError(errMsg(e));
      toast("Couldn't publish your post", "error", { label: "Again", run: submit });
    } finally {
      setBusy(false);
    }
  }

  const canPost = !busy && (body.trim().length > 0 || media.items.length > 0);

  return (
    <section data-tour="composer" className="flex gap-3 border-b border-border p-4 max-sm:px-4 max-sm:py-3">
      {company ? (
        <CompanyLogo name={company.name} src={company.logoUrl} size={40} />
      ) : (
        <Avatar name={viewer.name} src={viewer.imageUrl} />
      )}
      <div className="min-w-0 flex-1">
        <textarea
          rows={Math.min(8, Math.max(2, body.split("\n").length))}
          value={body}
          maxLength={MAX_POST_CHARS}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && canPost && submit()}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={company ? `Post as ${company.name}` : "Share an update or opportunity"}
          aria-label="Write a post"
          className="w-full resize-none bg-transparent pt-2 text-sm leading-relaxed placeholder:text-muted outline-none max-sm:pt-2.5 max-sm:text-base max-sm:[field-sizing:content]"
        />
        <MediaPreviews draft={media} disabled={busy} />
        {media.error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {media.error}
          </p>
        )}
        <div className="-ml-2 mt-2 flex items-center justify-between">
          <MediaButtons draft={media} disabled={busy} />
          <div className="flex items-center gap-3">
            {focused && canPost && (
              <span className="hidden text-xs text-muted sm:inline">Ctrl / ⌘ + Enter to post</span>
            )}
            {body.length > MAX_POST_CHARS - 200 && (
              <span className="text-xs tabular-nums text-muted">{MAX_POST_CHARS - body.length}</span>
            )}
            <button
              aria-busy={busy}
              type="button"
              disabled={!canPost}
              onClick={submit}
              className={cn(
                btnPrimary,
                "min-h-10 px-4 sm:min-h-0 max-sm:h-8 max-sm:min-h-8 max-sm:px-4 max-sm:relative max-sm:before:absolute max-sm:before:-inset-1 max-sm:before:content-['']",
              )}
            >
              Post
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
