"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import * as actions from "@/app/dashboard/actions";
import { categoryOf, hasPreview, verb, who, type Category, type NotificationType } from "@/lib/notification-format";
import type { Notification } from "@/lib/notifications";
import { setParam, Tabs, useClientValue } from "./kit";
import { NotificationRowsSkeleton } from "./skeleton";
import { ago, Avatar, btnGhost, Icon, icons, type IconDef } from "./ui";
import { useRealtime, type ClientEvent } from "./use-realtime";

type Page = { items: Notification[]; next: string | null };
export type NotificationTab = "all" | Category;
type Tab = NotificationTab;

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "posts", label: "Posts" },
  { id: "network", label: "Network" },
  { id: "jobs", label: "Jobs" },
];

const ICON: Record<NotificationType, IconDef> = {
  like: icons.like,
  repost: icons.repost,
  comment: icons.comment,
  thread: icons.comment,
  post: icons.article,
  follow: icons.connect,
  invite: icons.connect,
  accept: icons.check,
  applicant: icons.file,
  app_viewed: icons.jobs,
  app_shortlisted: icons.check,
  app_rejected: icons.close,
  job: icons.jobs,
  job_closed: icons.jobs,
};

const newestFirst = (a: Notification, b: Notification) => b.at - a.at;

type ListEvent = Extract<ClientEvent, { t: "notif" | "notif-del" | "notif-read" }>;
const isListEvent = (e: ClientEvent): e is ListEvent => e.t === "notif" || e.t === "notif-del" || e.t === "notif-read";

/** A pushed change applied to a newest-first list: new/updated moves into place, deleted goes, read marks. */
function applyEvent(items: Notification[], e: ListEvent): Notification[] {
  if (e.t === "notif") return [e.n, ...items.filter((n) => n.id !== e.n.id)].sort(newestFirst);
  if (e.t === "notif-del") return items.filter((n) => n.id !== e.id);
  return items.map((n) => (!e.id || n.id === e.id ? { ...n, read: true } : n));
}

/**
 * Clears the badge everywhere, but only while the page is actually on screen (a background tab left on Notifications
 * mustn't mark things seen), and at most once per burst: twenty likes in a second are one call, not twenty.
 */
function useMarkSeen() {
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(() => {
    if (document.visibilityState !== "visible") return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => actions.markSeen().catch(() => {}), 1000);
  }, []);
}

/** Split a newest-first list into Today / Earlier, dropping empty groups. `midnight` is null until mounted
    (the server doesn't know the viewer's time zone), so the first render is one plain list. */
function groups(items: Notification[], midnight: number | null): [string, Notification[]][] {
  if (midnight === null) return [["Notifications", items]];
  const today = items.filter((n) => n.at >= midnight);
  const earlier = items.filter((n) => n.at < midnight);
  return (
    [
      ["Today", today],
      ["Earlier", earlier],
    ] as [string, Notification[]][]
  ).filter(([, l]) => l.length > 0);
}

/** Notifications: everything that happens to you, grouped LinkedIn/X style, live via /api/realtime. */
export function Notifications({ initial, initialTab = "all" }: { initial: Page; initialTab?: Tab }) {
  const [page, setPage] = useState(initial);
  const [tab, setTab] = useState<Tab>(initialTab);
  const midnight = useClientValue<number | null>(() => new Date().setHours(0, 0, 0, 0), null);
  const [loading, setLoading] = useState(false);

  const refresh = () => actions.loadNotifications().then(setPage, () => {});
  const markSeen = useMarkSeen();

  // Being here (and looking at it) means they're seen: clears the badge on every open tab and device
  useEffect(() => {
    markSeen();
    const onShow = () => markSeen();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [markSeen]);

  useRealtime((e) => {
    // Missed pushes while the socket was down: reload the first page (older pages are history, they don't change)
    if (e.t === "resync") return void refresh().then(markSeen);
    // A known notification (more likes on the same post) moves to the top with its new count; read state and
    // deletions from other tabs and devices, and retracted likes/follows, apply in place
    if (!isListEvent(e)) return;
    setPage((p) => ({ ...p, items: applyEvent(p.items, e) }));
    if (e.t === "notif") markSeen();
  });

  async function more() {
    if (!page.next || loading) return;
    setLoading(true);
    try {
      const next = await actions.loadNotifications(page.next);
      setPage((p) => ({
        items: [...p.items, ...next.items.filter((n) => !p.items.some((x) => x.id === n.id))],
        next: next.next,
      }));
    } finally {
      setLoading(false);
    }
  }

  const patch = (fn: (n: Notification) => Notification | null) =>
    setPage((p) => ({ ...p, items: p.items.flatMap((n) => fn(n) ?? []) }));

  function open(n: Notification) {
    if (n.read) return;
    patch((x) => (x.id === n.id ? { ...x, read: true } : x));
    actions.markRead(n.id).catch(refresh);
  }

  function remove(n: Notification) {
    patch((x) => (x.id === n.id ? null : x));
    actions.deleteNotification(n.id).catch(refresh);
  }

  function readAll() {
    patch((x) => ({ ...x, read: true }));
    actions.markAllRead().catch(refresh);
  }

  const items = tab === "all" ? page.items : page.items.filter((n) => categoryOf(n.type) === tab);

  return (
    <>
      <header className="sticky top-14 z-10 border-b border-border bg-background/80 backdrop-blur sm:top-0">
        <div className="flex h-14 items-center justify-between px-4">
          <h1 className="text-sm font-medium">Notifications</h1>
          {page.items.some((n) => !n.read) && (
            <button type="button" className={btnGhost} onClick={readAll}>
              <Icon d={icons.check} size={14} />
              Mark all as read
            </button>
          )}
        </div>
        <div className="overflow-x-auto [scrollbar-width:none] sm:overflow-visible [&::-webkit-scrollbar]:hidden">
          <Tabs
            label="Notification types"
            tabs={TABS}
            value={tab}
            onChange={(t) => {
              setTab(t);
              setParam("tab", t === "all" ? null : t);
            }}
          />
        </div>
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-12 text-center">
          <Icon d={icons.notifications} size={28} className="text-muted" />
          <p className="mt-4 text-sm font-medium">{tab === "all" ? "No notifications yet" : "Nothing here"}</p>
          <p className="mt-1 max-w-sm text-pretty text-sm text-muted">
            {tab === "all"
              ? "Likes, comments, invitations and job updates show up here the moment they happen."
              : "Nothing in this category yet."}
          </p>
        </div>
      ) : (
        groups(items, midnight).map(([label, list]) => (
          <section key={label} aria-label={label}>
            {midnight !== null && (
              <h2 className="border-b border-border px-4 py-2 text-xs font-medium text-muted">{label}</h2>
            )}
            <ul>
              {list.map((n) => (
                <Row key={n.id} n={n} onOpen={open} onRemove={remove} />
              ))}
            </ul>
          </section>
        ))
      )}

      {loading ? (
        <NotificationRowsSkeleton n={3} />
      ) : (
        page.next && (
          <button
            type="button"
            onClick={more}
            className="h-12 w-full text-sm text-muted transition-colors hover:bg-surface hover:text-foreground"
          >
            Show earlier notifications
          </button>
        )
      )}
    </>
  );
}

function Row({
  n,
  onOpen,
  onRemove,
}: {
  n: Notification;
  onOpen: (n: Notification) => void;
  onRemove: (n: Notification) => void;
}) {
  const first = n.actors[0];
  return (
    <li className="group relative border-b border-border">
      <Link
        href={n.link}
        onClick={() => onOpen(n)}
        className="flex gap-3 px-4 py-3 pr-14 outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:pr-12"
      >
        <span className="relative shrink-0 self-start">
          <Avatar name={first?.name ?? "?"} src={first?.imageUrl ?? undefined} size={40} />
          <span className="absolute -bottom-1 -right-1 flex size-[18px] items-center justify-center rounded-full border-2 border-background bg-surface-hover text-foreground">
            <Icon d={ICON[n.type]} size={10} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm">
            <span className="font-medium">{who(n.actors, n.count)}</span>{" "}
            <span className="text-muted">{verb(n.type, n.body)}</span>
          </span>
          {hasPreview(n.type) && n.body && (
            <span className="mt-0.5 line-clamp-2 block break-words text-xs text-muted">{n.body}</span>
          )}
          <span className="mt-1 flex items-center gap-2 text-xs tabular-nums text-muted">
            <span className="shrink-0 whitespace-nowrap">{ago(n.at)}</span>
            {!n.read && (
              <>
                <span aria-hidden className="size-1.5 rounded-full bg-link" />
                <span className="sr-only">Unread</span>
              </>
            )}
          </span>
        </span>
      </Link>
      <button
        type="button"
        title="Delete notification"
        aria-label="Delete notification"
        onClick={() => onRemove(n)}
        className={`${btnGhost} absolute right-2 top-1.5 min-h-10 min-w-10 px-2 sm:right-3 sm:top-3 sm:min-h-0 sm:min-w-0 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100`}
      >
        <Icon d={icons.trash} size={14} />
      </button>
    </li>
  );
}

/** Dashboard right rail: the newest three, kept live. The full list lives at /dashboard/notifications. */
export function QuickNotifications({ initial }: { initial: Notification[] }) {
  const [items, setItems] = useState(initial);
  const reload = () => actions.loadLatestNotifications().then(setItems, () => {});
  useRealtime((e) => {
    // A deleted one leaves a gap the client can't fill (the 4th newest isn't here), so refetch the three
    if (e.t === "resync" || (e.t === "notif-del" && items.some((n) => n.id === e.id))) return void reload();
    if (isListEvent(e)) setItems((l) => applyEvent(l, e).slice(0, 3));
  });

  function open(n: Notification) {
    if (n.read) return;
    setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    actions.markRead(n.id).catch(() => {});
  }

  function readAll() {
    setItems((l) => l.map((x) => ({ ...x, read: true })));
    actions.markAllRead().catch(reload);
  }

  return (
    <section aria-labelledby="quick-notifs" className="border border-border bg-background light:bg-surface">
      <div className="flex h-12 items-center justify-between border-b border-border pl-4 pr-2">
        <h2 id="quick-notifs" className="text-[15px] font-semibold tracking-tight">
          Notifications
        </h2>
        {items.some((n) => !n.read) && (
          <button
            type="button"
            title="Mark all as read"
            aria-label="Mark all as read"
            onClick={readAll}
            className={btnGhost}
          >
            <Icon d={icons.check} size={16} />
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="flex flex-col items-center gap-2 px-4 py-6 text-center text-sm text-muted">
          <Icon d={icons.notifications} size={16} />
          No notifications
        </p>
      ) : (
        <ul>
          {items.map((n) => (
            <li key={n.id} className="border-b border-dashed border-border last:border-b-0">
              <Link
                href={n.link}
                onClick={() => open(n)}
                className="flex gap-3 px-4 py-3.5 outline-none transition-colors hover:bg-surface focus-visible:bg-surface light:hover:bg-surface-hover light:focus-visible:bg-surface-hover"
              >
                <Avatar name={n.actors[0]?.name ?? "?"} src={n.actors[0]?.imageUrl ?? undefined} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] leading-[18px]">
                    <span className="font-medium">{who(n.actors, n.count)}</span>{" "}
                    <span className="text-muted">{verb(n.type, n.body)}</span>
                  </span>
                  <span
                    className={`block text-xs leading-4 tabular-nums ${n.read ? "text-muted" : "font-medium text-foreground"}`}
                  >
                    {ago(n.at)}
                    {!n.read && <span className="sr-only"> · Unread</span>}
                  </span>
                  {hasPreview(n.type) && n.body && (
                    <span className="mt-2 block truncate border border-border bg-surface px-2.5 py-2 text-[13px] leading-[18px] light:bg-background">
                      {n.body}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/dashboard/notifications"
        className="flex h-10 items-center justify-center border-t border-border text-sm font-medium outline-none transition-colors hover:bg-surface focus-visible:bg-surface light:hover:bg-surface-hover light:focus-visible:bg-surface-hover"
      >
        See all
      </Link>
    </section>
  );
}
