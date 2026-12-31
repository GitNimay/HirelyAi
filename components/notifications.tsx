"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "@/components/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import * as actions from "@/app/dashboard/actions";
import {
  categoryOf,
  hasPreview,
  isSystem,
  QUICK_COUNT,
  verb,
  who,
  type Category,
  type NotificationType,
} from "@/lib/notification-format";
import { FluidList, spring } from "@/lib/fluid-hover";
import type { Notification } from "@/lib/notifications";
import { useClientValue } from "./client-value";
import { ask, setParam, Tabs, toast } from "./kit";
import { NotificationRowsSkeleton } from "./skeleton";
import { Ago } from "./clock";
import { cn } from "@/lib/utils";
import { Avatar, btnGhost, btnOutline, btnPrimary, Icon, type IconDef, icons, phoneCompact } from "./ui";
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
  mention: icons.at,
  post: icons.article,
  follow: icons.connect,
  invite: icons.connect,
  accept: icons.check,
  applicant: icons.file,
  app_viewed: icons.jobs,
  app_shortlisted: icons.check,
  app_rejected: icons.close,
  screening_done: icons.check,
  interview_due: icons.clock,
  job: icons.jobs,
  job_closed: icons.jobs,
  company_admin: icons.company,
  suggestion: icons.bulb,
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

  // Opened notifications are history: clear them in one go, unread ones stay
  async function clearRead() {
    const n = page.items.filter((x) => x.read).length;
    if (
      !(await ask({
        title: "Clear read notifications?",
        body: `${n} you've already opened will be removed. Unread ones stay. This can't be undone.`,
        confirm: "Clear",
        danger: true,
      }))
    )
      return;
    patch((x) => (x.read ? null : x));
    actions.clearNotifications("read").then(
      (cleared) => toast(`Cleared ${cleared} notification${cleared === 1 ? "" : "s"}`),
      () => {
        toast("Couldn't clear notifications. Try again.", "error");
        refresh();
      },
    );
  }

  const items = tab === "all" ? page.items : page.items.filter((n) => categoryOf(n.type) === tab);
  // Unread per tab, so the strip says where the new things are
  const count = (t: Tab) => page.items.filter((n) => !n.read && (t === "all" || categoryOf(n.type) === t)).length;

  return (
    <>
      <header className="sticky top-14 z-10 border-b border-border bg-background sm:top-0">
        <div className="flex h-14 items-center justify-between pl-4 pr-2">
          <h1 className="text-sm font-medium">Notifications</h1>
          <div className="flex items-center gap-1">
            {page.items.some((n) => !n.read) && (
              <button
                type="button"
                title="Mark all as read"
                aria-label="Mark all as read"
                className={`${btnGhost} px-2`}
                onClick={readAll}
              >
                <Icon d={icons.check} size={16} />
              </button>
            )}
            {page.items.some((n) => n.read) && (
              <button type="button" className={btnGhost} onClick={clearRead}>
                Clear read
              </button>
            )}
            <Link
              href="/settings/notifications"
              title="Notification settings"
              aria-label="Notification settings"
              className={`${btnGhost} px-2`}
            >
              <Icon d={icons.gear} size={16} />
            </Link>
          </div>
        </div>
        <div className="overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Tabs
            segment
            label="Notification types"
            tabs={TABS.map((t) => ({ ...t, count: count(t.id) || undefined }))}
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
        <NotifHover>
          {groups(items, midnight).map(([label, group]) => (
            <section key={label} aria-label={label}>
              {midnight !== null && <h2 className="relative px-4 pb-1 pt-5 text-xs font-medium text-muted">{label}</h2>}
              <ul>
                <AnimatePresence initial={false}>
                  {group.map((n) => (
                    <Row key={n.id} n={n} onOpen={open} onRemove={remove} />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))}
        </NotifHover>
      )}

      {loading ? (
        <NotificationRowsSkeleton n={3} />
      ) : (
        page.next && (
          <div className="px-4 pb-6 pt-2">
            <button type="button" onClick={more} className={`${btnGhost} h-10 w-full`}>
              Show earlier notifications
            </button>
          </div>
        )
      )}
    </>
  );
}

/** One fluid fill springs between rows, as in the nav rail. Hover state lives in FluidList so a move doesn't re-render every row. */
const NotifHover = ({ children }: { children: ReactNode }) => (
  <FluidList as="div" selector="[data-notif]">
    {children}
  </FluidList>
);
const QuickHover = ({ children }: { children: ReactNode }) => <FluidList selector="[data-notif]">{children}</FluidList>;

/** Comments read as a quote people answer; reactions and reposts only need a reminder of which post. */
const QUOTE: NotificationType[] = ["comment", "thread", "mention"];

function Row({
  n,
  onOpen,
  onRemove,
  compact,
}: {
  n: Notification;
  onOpen: (n: Notification) => void;
  /** The × on hover: deletes on the page, drops it from the rail. */
  onRemove: (n: Notification) => void;
  /** The right rail: smaller avatar, one-line quote. */
  compact?: boolean;
}) {
  const first = n.actors[0];
  const [busy, setBusy] = useState(false);
  const reduce = useReducedMotion();
  const pad = compact ? "px-4 py-3.5" : "p-4";
  const indent = compact ? "left-[60px]" : "left-[68px]";

  // Answering an invite retracts the notification server-side, which removes this row via realtime
  async function answer(accept: boolean) {
    if (!first || busy) return;
    setBusy(true);
    onOpen(n);
    try {
      await (accept ? actions.acceptInvite(first.id) : actions.ignoreInvite(first.id));
      if (accept) toast(`You're now connected with ${first.name}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't answer the invitation. Try again.", "error");
      setBusy(false);
    }
  }

  return (
    // Dashed separators run edge to edge between rows; none after the last, and none touching a hovered row.
    // A pushed notification grows in at the top; a cleared one folds away, so live changes read as changes.
    <motion.li
      layout={reduce ? false : "position"}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0, transition: reduce ? { duration: 0 } : spring.moderate.exit }}
      transition={reduce ? { duration: 0 } : spring.moderate}
      style={{ overflow: "hidden" }}
      data-notif
      // Unread rows carry a faint wash of the link blue (LinkedIn's cue); it fades out as the row is read.
      // Translucent, so the fluid hover fill still shows through. The rail lists only unread, so it skips the wash.
      className={`${!n.read && !compact ? "bg-link/[0.03] light:bg-link/[0.045]" : ""} transition-[background-color] duration-300 ease-out group relative after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-b after:border-dashed after:border-border last:after:hidden hover:after:hidden has-[+li:hover]:after:hidden`}
    >
      <Link
        href={n.link}
        onClick={() => onOpen(n)}
        className={`flex gap-3 ${pad} outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
      >
        <span className="relative shrink-0 self-start">
          <Avatar name={first?.name ?? "?"} src={first?.imageUrl ?? undefined} size={compact ? 32 : 40} />
          <span className="absolute -bottom-1 -right-1 flex size-[18px] items-center justify-center rounded-full border-2 border-background bg-surface-hover text-foreground">
            <Icon d={ICON[n.type]} size={10} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          {/* Right padding keeps the sentence clear of the time in the corner; previews use the full width */}
          <span className="block break-words pr-10 text-sm text-muted">
            {isSystem(n.type) ? (
              <span className={n.read ? "text-foreground/80" : "text-foreground"}>{verb(n.type, n.body)}</span>
            ) : (
              <>
                <span className={n.read ? "font-medium text-foreground/80" : "font-medium text-foreground"}>
                  {who(n.actors, n.count)}
                </span>{" "}
                {verb(n.type, n.body)}
              </>
            )}
          </span>
          {hasPreview(n.type) &&
            n.body &&
            (QUOTE.includes(n.type) ? (
              <span
                className={`mt-2.5 block break-words rounded-xl bg-surface px-3 py-2.5 max-sm:mr-8 text-sm text-foreground transition-colors group-hover:bg-surface-hover light:bg-surface-hover light:group-hover:bg-surface ${compact ? "truncate" : "line-clamp-3"}`}
              >
                {n.body}
              </span>
            ) : (
              <span className="mt-1 block truncate text-xs text-muted max-sm:pr-8">{n.body}</span>
            ))}
          {/* Room for the invite buttons, which sit outside the link (no buttons inside an <a>) */}
          {n.type === "invite" && <span aria-hidden className="block h-11 max-sm:h-[52px]" />}
        </span>
        <span
          // Unread is a quiet dot beside the time (one line, so the phones' always-visible clear button never meets it)
          className={`absolute right-4 flex flex-row-reverse items-center gap-1.5 text-xs tabular-nums text-muted ${compact ? "top-3.5" : "top-4"}`}
        >
          <span className="whitespace-nowrap">
            <Ago at={n.at} />
          </span>
          {!n.read && (
            <>
              <span className="sr-only">New</span>
              <span aria-hidden className="size-1.5 rounded-full bg-link" />
            </>
          )}
        </span>
      </Link>
      {n.type === "invite" && first && (
        <div className={`absolute ${compact ? "bottom-3.5" : "bottom-4"} ${indent} flex gap-2`}>
          <button type="button" className={cn(btnOutline, phoneCompact)} disabled={busy} onClick={() => answer(false)}>
            Ignore
          </button>
          <button type="button" className={cn(btnPrimary, phoneCompact)} disabled={busy} onClick={() => answer(true)}>
            Accept
          </button>
        </div>
      )}
      <button
        type="button"
        title="Clear notification"
        aria-label="Clear notification"
        onClick={() => onRemove(n)}
        className={`${btnGhost} absolute ${compact ? "bottom-2" : "bottom-3"} right-2 min-h-10 min-w-10 px-2 max-sm:bottom-0 sm:right-3 sm:min-h-0 sm:min-w-0 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100`}
      >
        <Icon d={icons.close} size={14} />
      </button>
    </motion.li>
  );
}

/**
 * Dashboard right rail: the newest four unread (QUICK_COUNT), kept live. Opening or clearing one takes it off the rail (it stays on
 * the full page as history) and the next unread slides up. The full list lives at /dashboard/notifications.
 */
export function QuickNotifications({ initial }: { initial: Notification[] }) {
  const [items, setItems] = useState(initial);
  const reload = () => actions.loadLatestNotifications().then(setItems, () => {});

  useRealtime((e) => {
    if (e.t === "resync") return void reload();
    // New or resurfaced (unread again): to the top. Anything that became read leaves.
    if (e.t === "notif")
      return setItems((l) =>
        e.n.read ? l.filter((x) => x.id !== e.n.id) : [e.n, ...l.filter((x) => x.id !== e.n.id)].slice(0, QUICK_COUNT),
      );
    // Read everywhere (another tab cleared it): the rail empties
    if (e.t === "notif-read" && !e.id) return setItems([]);
    // One read or deleted elsewhere: drop it and backfill from the server (the next unread isn't here)
    if ((e.t === "notif-read" || e.t === "notif-del") && items.some((n) => n.id === e.id)) {
      setItems((l) => l.filter((x) => x.id !== e.id));
      reload();
    }
  });

  // Opening and clearing both mark it read, which is what takes it off the rail
  function dismiss(n: Notification) {
    setItems((l) => l.filter((x) => x.id !== n.id));
    actions.markRead(n.id).then(reload, reload);
  }

  function clearAll() {
    setItems([]);
    actions.markAllRead().catch(reload);
  }

  return (
    <section aria-labelledby="quick-notifs" className="border border-border bg-background light:bg-surface">
      <div className="flex h-12 items-center justify-between border-b border-border pl-4 pr-2">
        <h2 id="quick-notifs" className="text-sm font-medium">
          Notifications
        </h2>
        {items.length > 0 && (
          <button type="button" title="Mark all as read" onClick={clearAll} className={`${btnGhost} h-7 px-2 text-xs`}>
            Clear
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <Caught>You&apos;re all caught up</Caught>
      ) : (
        <QuickHover>
          <AnimatePresence initial={false}>
            {items.map((n) => (
              <Row key={n.id} n={n} onOpen={dismiss} onRemove={dismiss} compact />
            ))}
          </AnimatePresence>
        </QuickHover>
      )}
      <div className="px-2 pb-2 pt-1">
        <Link href="/dashboard/notifications" className={`${btnGhost} h-9 w-full`}>
          See all notifications
        </Link>
      </div>
    </section>
  );
}

function Caught({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-col items-center gap-2 px-4 pb-4 pt-6 text-center text-sm text-muted">
      <Icon d={icons.check} size={16} />
      {children}
    </p>
  );
}
