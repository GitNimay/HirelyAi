"use client";

import { AnimatePresence } from "motion/react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useEffectEvent, useRef, useState } from "react";
import * as actions from "@/app/dashboard/actions";
import { loadUserPosts } from "@/app/in/actions";
import type { Comment, MediaInput } from "@/app/dashboard/actions";
import type { FeedPost, FeedTab, ProfileTab } from "@/lib/feed";
import { FluidList } from "@/lib/fluid-hover";
import { isVideo, MAX_COMMENT_CHARS, MAX_POST_CHARS } from "@/lib/media";
import { profileHref } from "@/lib/profile-fields";
import { moveReaction, type Reaction } from "@/lib/reactions";
import { playLike } from "@/lib/sfx";
import { cn } from "@/lib/utils";
import { Composer, MediaButtons, MediaPreviews, useMediaDraft, type AsCompany } from "./composer";
import { ask, Clamp, Count, Menu, Modal, scrollToTop, setParam, Tabs, toast } from "./kit";
import { LinkCard, LinkDraft, useLinkDraft } from "./link-card";
import { MentionText } from "./mention-text";
import { FeedVideo } from "./feed-video";
import { ReactionButton } from "./reaction-button";
import { CommentsSkeleton, PostsSkeleton } from "./skeleton";
import {
  ago,
  Avatar,
  btnGhost,
  btnOutline,
  btnPrimary,
  CompanyLogo,
  Icon,
  icons,
  menuItem,
  phoneCompact,
  ErrorText,
} from "./ui";
import { useRealtime } from "./use-realtime";

type Viewer = { id: string; name: string; imageUrl?: string };
type Page = { posts: FeedPost[]; next: string | null };
type Handlers = {
  react: (p: FeedPost, kind: Reaction | null) => void;
  repost: (p: FeedPost) => void;
  follow: (authorId: string) => void;
  edit: (p: FeedPost, body: string, media: MediaInput[], link?: string) => Promise<string | null>;
  remove: (p: FeedPost) => void;
};

const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong");
// One formatter per shape, built once. Same options as the old per-render toLocale* calls.
// Date.toLocaleString() defaults: numeric date and time (a bare DateTimeFormat would drop the time)
const editedStamp = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});
const hoverStamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const timeShort = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const dateMedium = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
/** "10:42 AM · Dec 3, 2026" */
const fullTime = (ms: number) => `${timeShort.format(ms)} · ${dateMedium.format(ms)}`;

/**
 * Home timeline, a single post when `single` (share links), or one member's posts / likes when `list` (profile tabs:
 * no header or composer, same cards and live updates). Live via /api/realtime.
 */
// `followingIds` only matters for the main feed's "new posts" pill; single posts and profile/company lists don't read it
export function Feed({
  viewer,
  initial,
  initialTab = "for-you",
  followingIds = [],
  single,
  list,
}: {
  viewer: Viewer;
  initial: Page;
  initialTab?: FeedTab;
  followingIds?: string[];
  single?: boolean;
  list?: { userId: string; tab: ProfileTab; empty: string; compose?: AsCompany };
}) {
  const [tab, setTab] = useState<FeedTab>(initialTab);
  const [page, setPage] = useState(initial);
  const [fresh, setFresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(() => new Set(followingIds));
  // Posts that arrived while the page was open (your own, or "Show new posts"): they rise in instead of popping
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  const sentinel = useRef<HTMLDivElement>(null);
  // Newest request wins: a slow For you response must not land after you switched to Following
  const request = useRef(0);
  // Each tab's last page, so switching back shows it at once and refreshes underneath (X keeps its tabs warm)
  const tabCache = useRef<Partial<Record<FeedTab, Page>>>({ [initialTab]: initial });

  // Untouched posts keep their object identity so a memoized card can skip the render
  const patch = (id: string, fn: (p: FeedPost) => Partial<FeedPost>) =>
    setPage((pg) => ({ ...pg, posts: pg.posts.map((p) => (p.id === id ? { ...p, ...fn(p) } : p)) }));

  /** `quiet`: refresh what's already on screen without the loading placeholders. `fresh`: mark new posts at the top as arrived. */
  async function load(t: FeedTab, { append = false, quiet = false, fresh = false } = {}) {
    const n = ++request.current;
    if (!quiet) setLoading(true);
    try {
      const cursor = append ? (page.next ?? undefined) : undefined;
      const res = list ? await loadUserPosts(list.userId, list.tab, cursor) : await actions.loadFeed(t, cursor);
      if (n !== request.current) return;
      if (fresh) {
        const shown = new Set(page.posts.map((p) => p.entryId));
        setArrived(new Set(res.posts.filter((p) => !shown.has(p.entryId)).map((p) => p.entryId)));
      }
      setPage((pg) => {
        const next = append
          ? {
              posts: [...pg.posts, ...res.posts.filter((p) => !pg.posts.some((q) => q.entryId === p.entryId))],
              next: res.next,
            }
          : res;
        if (!list) tabCache.current[t] = next;
        return next;
      });
      if (!append) setFresh(0);
    } catch {
      // keep what's on screen; a quiet refresh failing is invisible, and the next resync retries
    } finally {
      if (n === request.current) setLoading(false);
    }
  }

  useRealtime((e) => {
    if (e.t === "stats")
      patch(e.id, () => ({ likes: e.likes, reactions: e.reactions, comments: e.comments, reposts: e.reposts }));
    else if (e.t === "edit") patch(e.id, () => ({ body: e.body, media: e.media, link: e.link, editedAt: e.editedAt }));
    else if (e.t === "delete")
      setPage((pg) => ({ ...pg, posts: pg.posts.filter((p) => p.entryId !== e.id && p.id !== e.id) }));
    else if (e.t === "profile")
      setPage((pg) => ({
        ...pg,
        posts: pg.posts.map((p) => ({
          ...p,
          author:
            p.author.id === e.id
              ? { ...p.author, name: e.name, handle: e.handle, headline: e.headline, imageUrl: e.imageUrl }
              : p.author,
          repostedBy: p.repostedBy?.id === e.id ? { id: e.id, name: e.name } : p.repostedBy,
        })),
      }));
    else if (
      e.t === "post" &&
      !single &&
      !list &&
      e.authorId !== viewer.id &&
      (tab === "for-you" || following.has(e.authorId))
    )
      setFresh((n) => n + 1);
  });

  // Your own new post, once the outbox has sent it (components/outbox.ts): on top of the home timeline, or of the
  // company page it was posted as
  const composeAs = list?.compose?.id;
  useEffect(() => {
    if (single || (list && !composeAs)) return;
    const onPost = (e: Event) => {
      const p = (e as CustomEvent<FeedPost>).detail;
      if (composeAs && p.company?.id !== composeAs) return;
      setArrived(new Set([p.entryId]));
      // Uploads can finish after a move to this page, which may have loaded the post already
      setPage((pg) => ({ ...pg, posts: [p, ...pg.posts.filter((q) => q.entryId !== p.entryId)] }));
    };
    window.addEventListener("posted", onPost);
    return () => window.removeEventListener("posted", onPost);
  }, [single, list, composeAs]);

  const loadMore = useEffectEvent(() => {
    if (page.next && !loading) load(tab, { append: true });
  });
  useEffect(() => {
    if (!sentinel.current) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && loadMore(), { rootMargin: "600px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, []);

  const handlersRef = useRef<Handlers>(null!);
  // Stable for the life of the feed. Calls go through handlersRef, so one like re-renders only that card.
  const [cardHandlers] = useState<Handlers>(() => ({
    react: (p, kind) => handlersRef.current.react(p, kind),
    repost: (p) => handlersRef.current.repost(p),
    follow: (authorId) => handlersRef.current.follow(authorId),
    edit: (p, body, media, link) => handlersRef.current.edit(p, body, media, link),
    remove: (p) => handlersRef.current.remove(p),
  }));
  const handlers: Handlers = {
    async react(p: FeedPost, kind: Reaction | null) {
      if (kind === p.reaction) return;
      if (kind) playLike();
      // Optimistic: move the viewer's reaction locally; on failure move it back from whatever it is now
      const to = (q: FeedPost, k: Reaction | null) => ({
        reaction: k,
        reactions: moveReaction(q.reactions, q.reaction, k),
        likes: q.likes + (k ? 1 : 0) - (q.reaction ? 1 : 0),
      });
      const prev = p.reaction;
      patch(p.id, (q) => to(q, kind));
      try {
        await actions.react(p.id, kind);
      } catch {
        patch(p.id, (q) => to(q, prev));
        toast("Couldn't update your reaction. Try again.", "error");
      }
    },
    async repost(p: FeedPost) {
      patch(p.id, (q) => ({ reposted: !q.reposted, reposts: q.reposts + (q.reposted ? -1 : 1) }));
      try {
        const { reposted } = await actions.toggleRepost(p.id);
        if (reposted)
          toast("Reposted to your profile", undefined, { label: "Undo", undo: true, run: () => handlers.repost(p) });
        else toast("Repost removed");
      } catch {
        patch(p.id, (q) => ({ reposted: !q.reposted, reposts: q.reposts + (q.reposted ? -1 : 1) }));
        toast("Couldn't update the repost. Try again.", "error");
      }
    },
    async follow(authorId: string) {
      // Optimistic, like X: the button flips now, the server confirms (or we flip back)
      const set = (now: boolean) => {
        setFollowing((s) => {
          const n = new Set(s);
          if (now) n.add(authorId);
          else n.delete(authorId);
          return n;
        });
        setPage((pg) => ({
          ...pg,
          posts: pg.posts.map((p) => (p.author.id === authorId && p.following !== now ? { ...p, following: now } : p)),
        }));
      };
      const was = page.posts.find((p) => p.author.id === authorId)?.following ?? following.has(authorId);
      set(!was);
      const res = await actions.toggleFollow(authorId).catch(() => null);
      if (!res) {
        set(was);
        return toast("Couldn't update. Try again.", "error");
      }
      if (res.following === was) set(res.following);
    },
    async edit(p: FeedPost, body: string, media: MediaInput[], link?: string) {
      const res = await actions.editPost(p.id, { body, media, link });
      if ("error" in res) return res.error;
      patch(p.id, () => ({ body: res.body, media: res.media, link: res.link, editedAt: res.editedAt }));
      return null;
    },
    async remove(p: FeedPost) {
      if (
        !(await ask({
          title: "Delete post?",
          body: "It will be removed from your profile and everyone's feed. This can't be undone.",
          confirm: "Delete",
          danger: true,
        }))
      )
        return;
      try {
        await actions.deletePost(p.entryId);
      } catch {
        return toast("Couldn't delete the post. Try again.", "error");
      }
      setPage((pg) => ({ ...pg, posts: pg.posts.filter((q) => q.entryId !== p.entryId && q.id !== p.entryId) }));
      toast("Post deleted");
    },
  };
  // Stable card callbacks read this when they run. It has to be current for this commit, before child effects.
  // eslint-disable-next-line react-hooks/refs -- ref-forwarding: writing it here is the update, not a render dependency
  handlersRef.current = handlers;

  return (
    <>
      {!single && !list && (
        <>
          <header className="sticky top-14 z-10 border-b border-border bg-background sm:top-0">
            <Tabs
              label="Feed"
              fill
              tabs={[
                { id: "for-you", label: "For you" },
                { id: "following", label: "Following" },
              ]}
              value={tab}
              onChange={(t) => {
                if (t === tab) return;
                setTab(t);
                setParam("tab", t === "for-you" ? null : t);
                setArrived(new Set());
                const cached = tabCache.current[t];
                // Seen this tab already: show it now and refresh underneath. Otherwise placeholders, never the other tab's posts.
                setPage(cached ?? { posts: [], next: null });
                load(t, { quiet: !!cached });
              }}
            />
          </header>
          {/* Phones post from the floating compose button instead (one entry point, more feed above the fold) */}
          <div className="max-sm:hidden">
            <Composer viewer={viewer} />
          </div>
        </>
      )}

      {list?.compose && <Composer viewer={viewer} company={list.compose} />}

      {fresh > 0 && (
        <div className="sticky top-28 z-10 flex justify-center sm:top-16" aria-live="polite">
          <button
            type="button"
            onClick={() => {
              load(tab, { quiet: true, fresh: true });
              scrollToTop();
            }}
            className="enter-drop mt-2 flex h-8 min-h-10 items-center gap-1.5 rounded-md bg-link pl-3 pr-4 text-sm font-medium text-white shadow-(--shadow-pop) transition-[scale,filter] duration-150 ease-out hover:brightness-110 motion-safe:active:scale-[0.97] sm:min-h-0"
          >
            <Icon d="arrowUp" size={14} className="stroke-[2.25]" />
            Show {fresh} new {fresh === 1 ? "post" : "posts"}
          </button>
        </div>
      )}

      <FluidList as="div" selector="article.feed-card">
        {page.posts.map((p) => (
          <PostCard
            key={p.entryId}
            post={p}
            viewer={viewer}
            detail={single}
            arrived={arrived.has(p.entryId)}
            {...cardHandlers}
          />
        ))}
      </FluidList>

      {!single && (
        <div ref={sentinel}>
          {loading ? (
            <PostsSkeleton n={page.posts.length ? 2 : 3} />
          ) : (
            <p className="py-8 text-center text-sm text-muted">
              {page.posts.length === 0
                ? list
                  ? list.empty
                  : tab === "following"
                    ? "Follow people to see their posts here."
                    : "No posts yet. Be the first to share something."
                : page.next
                  ? ""
                  : "You're all caught up."}
            </p>
          )}
        </div>
      )}
    </>
  );
}

const mediaUrl = (key: string) => `/api/media/${key}`;

/** Inline editor for an own post: text plus keep/remove/add photos or a video. */
function PostEditor({ post, save, onDone }: { post: FeedPost; save: Handlers["edit"]; onDone: () => void }) {
  const [body, setBody] = useState(post.body);
  const [busy, setBusy] = useState(false);
  const media = useMediaDraft(post.media);
  const draft = useLinkDraft(body, post);
  const link = (media.items.length === 0 && draft.link) || undefined;
  const sig = (m: { key?: string; alt?: string }[]) => JSON.stringify(m.map((x) => [x.key, x.alt ?? ""]));
  const changed =
    body.trim() !== post.body || media.hasNew || sig(media.items) !== sig(post.media) || link !== post.link?.url;
  const canSave = !busy && changed && (body.trim().length > 0 || media.items.length > 0);

  async function submit() {
    setBusy(true);
    media.setError("");
    try {
      const err = await save(post, body, await media.upload(), link);
      if (err) throw new Error(err);
      media.release();
      onDone();
    } catch (e) {
      media.setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <textarea
        autoFocus
        rows={Math.min(10, Math.max(3, body.split("\n").length))}
        value={body}
        maxLength={MAX_POST_CHARS}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) onDone();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSave) submit();
        }}
        aria-label="Edit post"
        className="w-full resize-none rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover bg-surface px-3 py-2 text-sm leading-relaxed outline-none focus:border-ring"
      />
      <MediaPreviews draft={media} disabled={busy} />
      {media.items.length === 0 && <LinkDraft draft={draft} disabled={busy} />}
      {media.error && <ErrorText className="mt-2">{media.error}</ErrorText>}
      <div className="mt-2 flex items-center justify-between">
        <MediaButtons draft={media} disabled={busy} />
        <div className="flex gap-2">
          <button type="button" onClick={onDone} disabled={busy} className={`${btnGhost} min-h-10 sm:min-h-0`}>
            Cancel
          </button>
          <button
            aria-busy={busy}
            type="button"
            onClick={submit}
            disabled={!canSave}
            className={`${btnPrimary} min-h-10 px-4 sm:min-h-0`}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// X-style actions: icon + count, a soft tinted fill on hover. px-2 so the glyph lines up with text when the row sits at -ml-2.
const act =
  "flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted outline-none transition-[background-color,color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-safe:active:scale-[0.94] max-sm:relative max-sm:before:absolute max-sm:before:-inset-1 max-sm:before:content-['']";
const moreBtn =
  "flex size-9 items-center justify-center rounded-md text-muted outline-none press hover:bg-link/10 hover:text-link focus-visible:ring-2 focus-visible:ring-ring max-sm:relative max-sm:before:absolute max-sm:before:-inset-0.5 max-sm:before:content-['']";
const named = (label: string, n: number) => (n > 0 ? `${label}, ${n}` : label);

/** A timeline card, or the post page's focused post (`detail`): author on top, full-width text, stats, comments. */
const PostCard = memo(function PostCard({
  post: p,
  viewer,
  detail,
  arrived,
  react,
  repost,
  follow,
  edit,
  remove,
}: { post: FeedPost; viewer: Viewer; detail?: boolean; arrived?: boolean } & Handlers) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const mine = p.author.id === viewer.id;
  const ownEntry = p.repostedBy ? p.repostedBy.id === viewer.id : mine;
  const href = `/dashboard/post/${p.id}`;
  // A company post shows as the page; its admin author stays behind the scenes
  const who = p.company
    ? {
        name: p.company.name,
        href: `/company/${p.company.slug}`,
        avatar: <CompanyLogo name={p.company.name} src={p.company.logoUrl} size={40} />,
        sub: "Company page",
      }
    : {
        name: p.author.name,
        href: profileHref(p.author),
        avatar: <Avatar name={p.author.name} src={p.author.imageUrl ?? undefined} />,
        sub: p.author.headline,
      };
  const first = p.author.name.split(" ")[0];

  async function share() {
    const url = `${location.origin}/post/${p.id}`; // public page; members are sent on to the app
    if (navigator.share) {
      await navigator.share({ url, title: `Post by ${who.name}` }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(url).then(
        () => toast("Link copied"),
        () => toast("Couldn't copy the link", "error"),
      );
    }
  }

  // Like X, the whole card opens the post, except its own links, buttons, media, dialogs and selected text.
  // Keyboard users get there through the timestamp link.
  function open(e: React.MouseEvent) {
    if (detail || editing) return;
    if ((e.target as Element).closest("a,button,video,textarea,input,dialog,[role=menu]")) return;
    if (getSelection()?.toString()) return;
    if (e.metaKey || e.ctrlKey) window.open(href, "_blank");
    else router.push(href);
  }

  const menu = (ownEntry || (!mine && !p.company)) && (
    <Menu
      label="More options"
      button={<Icon d={icons.more} size={18} />}
      className={cn(moreBtn, "-mr-2", !detail && "-mt-2")}
      panelClassName="right-0 top-10 w-52"
    >
      {ownEntry && !p.repostedBy && (
        <button type="button" role="menuitem" onClick={() => setEditing(true)} className={menuItem}>
          <Icon d={icons.edit} size={14} /> Edit post
        </button>
      )}
      {ownEntry && !p.repostedBy && (
        <button type="button" role="menuitem" onClick={() => remove(p)} className={`${menuItem} text-danger`}>
          <Icon d={icons.trash} size={14} /> Delete post
        </button>
      )}
      {ownEntry && p.repostedBy && (
        <button type="button" role="menuitem" onClick={() => repost(p)} className={menuItem}>
          <Icon d={icons.repost} size={14} /> Undo repost
        </button>
      )}
      {!mine && !p.company && (
        <button type="button" role="menuitem" onClick={() => follow(p.author.id)} className={menuItem}>
          <Icon d={icons.connect} size={14} /> {p.following ? "Unfollow" : "Follow"} {first}
        </button>
      )}
    </Menu>
  );

  const body = editing ? (
    <PostEditor post={p} save={edit} onDone={() => setEditing(false)} />
  ) : (
    <>
      {p.body &&
        (detail ? (
          <p className="mt-3 whitespace-pre-wrap break-words text-pretty text-[17px] leading-[26px]">
            <MentionText text={p.body} />
          </p>
        ) : (
          <Clamp className="mt-1.5 whitespace-pre-wrap break-words text-pretty text-[15px] leading-[22px]">
            <MentionText text={p.body} />
          </Clamp>
        ))}
      <MediaGrid media={p.media} />
      {p.link && <LinkCard card={p.link} />}
    </>
  );

  const size = detail ? 20 : 18;
  const actions = (
    <>
      <button
        type="button"
        data-href={detail ? undefined : href}
        aria-label={named("Comment", p.comments)}
        onClick={() => (detail ? document.getElementById("reply")?.focus() : router.push(href))}
        className={cn(act, "hover:bg-link/10 hover:text-link")}
      >
        <Icon d={icons.comment} size={size} />
        {!detail && <Count n={p.comments} />}
      </button>
      <button
        type="button"
        aria-label={named("Repost", p.reposts)}
        aria-pressed={p.reposted}
        disabled={mine}
        title={mine ? "You can't repost your own post" : undefined}
        onClick={() => repost(p)}
        className={cn(act, !mine && "hover:bg-success/10 hover:text-success", p.reposted && "text-success")}
      >
        <Icon d={icons.repost} size={size} />
        {!detail && <Count n={p.reposts} />}
      </button>
      <ReactionButton
        reaction={p.reaction}
        onReact={(k) => react(p, k)}
        className={cn(act, "hover:bg-link/10 hover:text-link")}
      >
        {!detail && <Count n={p.likes} />}
      </ReactionButton>
      <button type="button" aria-label="Share" onClick={share} className={cn(act, "hover:bg-link/10 hover:text-link")}>
        <Icon d={icons.share} size={size} />
      </button>
    </>
  );

  if (detail) {
    const stats = [
      [p.reposts, "Repost"],
      [p.likes, "Reaction"],
      [p.comments, "Comment"],
    ].filter(([n]) => Number(n) > 0) as [number, string][];
    return (
      <article>
        <div className="flex items-center gap-3 px-4 pt-4">
          <Link href={who.href} aria-label={who.name} className="shrink-0 rounded-full">
            {who.avatar}
          </Link>
          <div className="min-w-0 flex-1">
            <Link href={who.href} className="block truncate text-[15px] leading-5 font-medium hover:underline">
              {who.name}
            </Link>
            {who.sub && <p className="truncate text-[13px] leading-[18px] text-muted">{who.sub}</p>}
          </div>
          {!mine && !p.company && (
            <button
              type="button"
              onClick={() => follow(p.author.id)}
              className={cn(p.following ? btnOutline : btnPrimary, phoneCompact, "px-4")}
            >
              {p.following ? "Following" : "Follow"}
            </button>
          )}
          {menu}
        </div>
        <div className="px-4">
          {body}
          <p className={cn("mt-4 text-sm text-muted", stats.length === 0 && "pb-4")} suppressHydrationWarning>
            <time dateTime={new Date(p.createdAt).toISOString()}>{fullTime(p.createdAt)}</time>
            {p.editedAt && " · Edited"}
          </p>
          {stats.length > 0 && (
            <p className="flex flex-wrap gap-x-5 gap-y-1 pt-1.5 pb-4 text-sm text-muted">
              {stats.map(([n, w]) => (
                <span key={w}>
                  <Count n={n} className="font-medium text-foreground" /> {w}
                  {n === 1 ? "" : "s"}
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="flex h-13 items-center justify-between border-y border-border px-2">{actions}</div>
        <Comments postId={p.id} count={p.comments} authorId={p.author.id} viewer={viewer} />
      </article>
    );
  }

  return (
    <article
      data-href={href}
      onClick={open}
      className={cn(
        "feed-card relative cursor-pointer border-b border-border px-4 pb-1",
        p.repostedBy ? "pt-2" : "pt-3",
        arrived && "enter-up",
      )}
    >
      {p.repostedBy && (
        <p className="flex items-center gap-3 pb-1 text-[13px] font-medium text-muted">
          <span className="flex w-10 shrink-0 justify-end">
            <Icon d={icons.repost} size={14} />
          </span>
          <span className="min-w-0 truncate">
            {p.repostedBy.id === viewer.id ? (
              "You"
            ) : (
              <Link href={`/in/${p.repostedBy.id}`} className="hover:underline">
                {p.repostedBy.name}
              </Link>
            )}{" "}
            reposted
          </span>
        </p>
      )}
      <div className="flex gap-3">
        <Link href={who.href} aria-label={who.name} className="shrink-0 self-start rounded-full">
          {who.avatar}
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline gap-1 text-[15px] leading-5">
                <Link href={who.href} className="min-w-0 truncate font-medium hover:underline">
                  {who.name}
                </Link>
                <Link href={href} className="shrink-0 text-muted hover:underline">
                  · <Time ms={p.createdAt} />
                </Link>
                {p.editedAt && (
                  <span className="shrink-0 text-muted" title={editedStamp.format(p.editedAt)} suppressHydrationWarning>
                    · Edited
                  </span>
                )}
              </p>
              {who.sub && <p className="truncate text-[13px] leading-[18px] text-muted">{who.sub}</p>}
            </div>
            {menu}
          </div>
          {body}
          <div className="-ml-2 mt-1 flex max-w-[440px] items-center justify-between">{actions}</div>
        </div>
      </div>
    </article>
  );
});

/** Relative time ("3h"), with the full date on hover and for assistive tech. */
function Time({ ms }: { ms: number }) {
  return (
    <time dateTime={new Date(ms).toISOString()} title={hoverStamp.format(ms)} suppressHydrationWarning>
      {ago(ms)}
    </time>
  );
}

/** Photos open in a lightbox (Ctrl/⌘-click still opens the file in a new tab). Three photos: one tall, two stacked, like X. */
function MediaGrid({ media }: { media: FeedPost["media"] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (media.length === 0) return null;
  const src = mediaUrl;
  if (isVideo(media[0].type)) return <FeedVideo src={src(media[0].key)} />;
  const n = media.length;
  return (
    <>
      <div
        className={`mt-3 grid gap-0.5 overflow-hidden rounded-xl border border-border ${n > 1 ? "grid-cols-2" : ""}`}
      >
        {media.map((m, i) => {
          const tall = n === 3 && i === 0;
          return (
            <a
              key={m.key}
              href={src(m.key)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open image${n > 1 ? ` ${i + 1} of ${n}` : ""}${m.alt ? `: ${m.alt}` : ""}`}
              className={`block ${tall ? "row-span-2" : ""}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                setOpen(i);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- auth-gated R2 media, served by /api/media */}
              <img
                src={src(m.key)}
                alt={m.alt ?? ""}
                loading="lazy"
                decoding="async"
                className={`w-full bg-surface object-cover ${tall ? "h-full" : n > 1 ? "aspect-square" : "max-h-[520px]"}`}
              />
            </a>
          );
        })}
      </div>
      <AnimatePresence>
        {open !== null && (
          <Modal title={n > 1 ? `Image ${open + 1} of ${n}` : "Image"} wide onClose={() => setOpen(null)}>
            <div className="flex items-center justify-center gap-2 rounded-b-[5px] bg-black/40 p-2">
              {n > 1 && (
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={() => setOpen((open + n - 1) % n)}
                  className={`${btnGhost} min-h-10 min-w-10 px-2 sm:min-h-0 sm:min-w-0`}
                >
                  <Icon d={icons.back} size={18} />
                </button>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element -- auth-gated R2 media, served by /api/media */}
              <img
                src={src(media[open].key)}
                alt={media[open].alt ?? ""}
                className="max-h-[75vh] min-w-0 flex-1 object-contain"
              />
              {n > 1 && (
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={() => setOpen((open + 1) % n)}
                  className={`${btnGhost} min-h-10 min-w-10 px-2 sm:min-h-0 sm:min-w-0`}
                >
                  <Icon d={icons.back} size={18} className="rotate-180" />
                </button>
              )}
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </>
  );
}

/** The post page's conversation: a reply box, then every comment, oldest first. */
function Comments({
  postId,
  count,
  authorId,
  viewer,
}: {
  postId: string;
  count: number;
  authorId: string;
  viewer: Viewer;
}) {
  const [items, setItems] = useState<Comment[] | null>(null);
  // Your reply, shown at once while it saves (X and LinkedIn don't wait for the round trip). `id` is a local placeholder.
  const [pending, setPending] = useState<Comment | null>(null);
  // Replies that arrived while you watched: they rise in
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const me = viewer.id;
  // (Re)load when opened and whenever the live count changes, so others' comments appear in realtime
  useEffect(() => {
    let live = true;
    actions.loadComments(postId).then(
      (c) =>
        live &&
        setItems((old) => {
          // First load shows as is; later loads (someone replied) mark what's new. Yours rose in when you sent it.
          if (old)
            setArrived(
              new Set(c.filter((x) => x.author.id !== me && !old.some((o) => o.id === x.id)).map((x) => x.id)),
            );
          return c;
        }),
      () => live && setError("Couldn't load comments"),
    );
    return () => {
      live = false;
    };
  }, [postId, count, me]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    const text = body;
    setBusy(true);
    setError("");
    setPending({
      id: "pending",
      body: text.trim(),
      createdAt: Date.now(),
      editedAt: null,
      author: { id: viewer.id, name: viewer.name, imageUrl: viewer.imageUrl ?? null, handle: null, headline: null },
    });
    setBody(""); // the box clears now, like a sent message
    try {
      const res = await actions.addComment(postId, text);
      if ("error" in res) throw new Error(res.error);
      // Your own reply already rose in as the placeholder: it swaps in place; only others' new replies animate
      setArrived(
        new Set(
          res.comments.filter((x) => x.author.id !== viewer.id && !items?.some((o) => o.id === x.id)).map((x) => x.id),
        ),
      );
      setItems(res.comments);
    } catch (err) {
      setBody((b) => b || text); // give the words back so nothing is lost
      setError(errMsg(err));
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  async function save(c: Comment, text: string) {
    const res = await actions.editComment(c.id, text).catch((e: unknown) => ({ error: errMsg(e) }));
    if ("error" in res) return res.error;
    setItems((xs) => xs && xs.map((x) => (x.id === c.id ? { ...x, ...res } : x)));
    return null;
  }

  async function remove(c: Comment) {
    if (!(await ask({ title: "Delete comment?", body: "This can't be undone.", confirm: "Delete", danger: true })))
      return;
    try {
      await actions.deleteComment(c.id);
    } catch {
      return toast("Couldn't delete the comment. Try again.", "error");
    }
    setItems((xs) => xs && xs.filter((x) => x.id !== c.id));
    toast("Comment deleted");
  }

  return (
    <section aria-label="Comments">
      <form onSubmit={submit} className="flex items-start gap-3 border-b border-border px-4 py-3">
        <Avatar name={viewer.name} src={viewer.imageUrl} />
        <textarea
          id="reply"
          rows={1}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()}
          maxLength={MAX_COMMENT_CHARS}
          placeholder="Post your comment"
          aria-label="Post your comment"
          className="max-h-60 min-w-0 flex-1 resize-none bg-transparent py-2 text-[17px] leading-6 outline-none placeholder:text-muted [field-sizing:content]"
        />
        {/* No spinner: the reply itself shows below as "Sending…" */}
        <button type="submit" disabled={busy || !body.trim()} className={cn(btnPrimary, "mt-1 max-sm:mt-0 px-4")}>
          Reply
        </button>
      </form>
      {error && <ErrorText className="border-b border-border px-4 py-3">{error}</ErrorText>}
      {items === null ? (
        <div className="p-4">
          <CommentsSkeleton />
        </div>
      ) : items.length === 0 && !pending ? (
        <p className="px-4 py-10 text-center text-sm text-muted">No comments yet. Start the conversation.</p>
      ) : (
        <ul>
          {items.map((c) => (
            <CommentRow
              key={c.id}
              c={c}
              own={c.author.id === viewer.id}
              byAuthor={c.author.id === authorId}
              arrived={arrived.has(c.id)}
              save={save}
              remove={remove}
            />
          ))}
          {pending && (
            <CommentRow
              c={pending}
              own={false}
              byAuthor={pending.author.id === authorId}
              pending
              save={save}
              remove={remove}
            />
          )}
        </ul>
      )}
    </section>
  );
}

function CommentRow({
  c,
  own,
  byAuthor,
  arrived,
  pending,
  save,
  remove,
}: {
  c: Comment;
  own: boolean;
  byAuthor: boolean;
  arrived?: boolean;
  /** Still saving: dimmed, no menu, and announced as sending. */
  pending?: boolean;
  save: (c: Comment, text: string) => Promise<string | null>;
  remove: (c: Comment) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canSave = !busy && !!draft?.trim() && draft.trim() !== c.body;

  async function submit() {
    if (!canSave) return;
    setBusy(true);
    const err = await save(c, draft!);
    setBusy(false);
    if (err) setError(err);
    else setDraft(null);
  }

  return (
    <li
      aria-busy={pending || undefined}
      className={cn(
        "flex gap-3 border-b border-border px-4 py-3 last:border-b-0",
        (arrived || pending) && "enter-up",
        pending && "pending",
      )}
    >
      <Link href={profileHref(c.author)} aria-label={c.author.name} className="shrink-0 self-start rounded-full">
        <Avatar name={c.author.name} src={c.author.imageUrl ?? undefined} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-[15px] leading-5">
              <Link href={profileHref(c.author)} className="min-w-0 truncate font-medium hover:underline">
                {c.author.name}
              </Link>
              <span className="shrink-0 text-muted">
                · {pending ? "Sending…" : <Time ms={c.createdAt} />}
                {c.editedAt && " · Edited"}
              </span>
              {byAuthor && (
                <span className="ml-1 shrink-0 rounded-sm border border-border px-1.5 text-xs leading-[18px] font-medium text-muted">
                  Author
                </span>
              )}
            </p>
            {c.author.headline && <p className="truncate text-[13px] leading-[18px] text-muted">{c.author.headline}</p>}
          </div>
          {own && draft === null && (
            <Menu
              label="Comment options"
              button={<Icon d={icons.more} size={18} />}
              className={cn(moreBtn, "-mt-2 -mr-2")}
              panelClassName="right-0 top-10 w-48"
            >
              <button type="button" role="menuitem" onClick={() => setDraft(c.body)} className={menuItem}>
                <Icon d={icons.edit} size={14} /> Edit comment
              </button>
              <button type="button" role="menuitem" onClick={() => remove(c)} className={`${menuItem} text-danger`}>
                <Icon d={icons.trash} size={14} /> Delete comment
              </button>
            </Menu>
          )}
        </div>
        {draft === null ? (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-[22px]">
            <MentionText text={c.body} />
          </p>
        ) : (
          <div className="mt-2">
            <textarea
              autoFocus
              value={draft}
              maxLength={MAX_COMMENT_CHARS}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) setDraft(null);
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
              }}
              aria-label="Edit comment"
              className="max-h-60 w-full resize-none rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover bg-surface px-3 py-2 text-[15px] leading-[22px] outline-none focus:border-ring [field-sizing:content]"
            />
            {error && <ErrorText className="mt-1">{error}</ErrorText>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={busy} className={btnGhost}>
                Cancel
              </button>
              <button type="button" aria-busy={busy} onClick={submit} disabled={!canSave} className={btnPrimary}>
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
