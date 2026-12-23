"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as actions from "@/app/dashboard/actions";
import type { Network as Net, Person } from "@/lib/network";
import { FluidHoverHighlight, FluidList, fluidRow, useFluidHover } from "@/lib/fluid-hover";
import { profileHref } from "@/lib/profile-fields";
import type { NetEvent } from "@/lib/realtime";
import { Arrivals, ask, Menu, setParam, Tabs, toast, useArrival } from "./kit";
import { Loading, PersonRowSkeleton, times } from "./skeleton";
import { Ago, useHourStart } from "./clock";
import { cn } from "@/lib/utils";
import { Avatar, btn, btnGhost, btnOutline, btnPrimary, fmt, Icon, icons, menuItem, phoneCompact } from "./ui";
import { useRealtime } from "./use-realtime";

export type NetworkTab = "grow" | "connections" | "invitations";
type Tab = NetworkTab;

const without = (list: Person[], id: string) => list.filter((p) => p.id !== id);
const upsert = (list: Person[], p: Person) => [p, ...without(list, p.id)];

/** Same transition for our own clicks (instant) and for pushed events (other tabs, other people); applying twice is harmless. */
function apply(net: Net, { kind, dir, person }: Pick<NetEvent, "kind" | "dir" | "person">): Net {
  const p = { ...person, at: person.at || Date.now() }; // suggestions carry no timestamp yet
  switch (kind) {
    case "invite":
      return dir === "in"
        ? { ...net, received: upsert(net.received, p), suggestions: without(net.suggestions, p.id) }
        : // Your own invite keeps the card in People you may know (now "Pending"), so the grid doesn't jump
          { ...net, sent: upsert(net.sent, p) };
    case "uninvite":
      return { ...net, received: without(net.received, p.id), sent: without(net.sent, p.id) };
    case "connect":
      return {
        ...net,
        received: without(net.received, p.id),
        sent: without(net.sent, p.id),
        suggestions: without(net.suggestions, p.id),
        connections: upsert(net.connections, p),
      };
    case "disconnect":
      return { ...net, connections: without(net.connections, p.id) };
    default:
      return net;
  }
}

/** Fresh facts about someone (mutuals, "follows you", profile) wherever they're listed, keeping each list's own time. */
const refresh = (list: Person[], p: Person) => list.map((x) => (x.id === p.id ? { ...p, at: x.at } : x));
const touch = (net: Net, p: Person): Net => ({
  ...net,
  received: refresh(net.received, p),
  sent: refresh(net.sent, p),
  connections: refresh(net.connections, p),
  suggestions: refresh(net.suggestions, p),
});

function why(p: Person) {
  if (p.mutual) return `${p.mutual} mutual connection${p.mutual === 1 ? "" : "s"}`;
  return p.followsYou ? "Follows you" : null;
}

// Array, not a fragment: a newline between {lead} and <Ago> would render as a second space.
function stamped(before: string | null, at: number) {
  return [before, <Ago key="t" at={at} />];
}

/** My Network: Grow (invitations to answer, people you may know), Connections, Invitations (received and sent). Live via /api/realtime. */
export function Network({ initial, initialTab = "grow" }: { initial: Net; initialTab?: Tab }) {
  const [net, setNet] = useState(initial);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(6); // suggestion cards on screen; the server sends up to 24
  const [sort, setSort] = useState<"recent" | "name">("recent");
  // "This week" moves on the hour. The shared clock notifies every 30s; this snapshot does not, so the list stays put.
  const hourStart = useHourStart();
  const weekAgo = hourStart === null ? null : hourStart - 7 * 86_400_000;
  const [query, setQuery] = useState("");
  const [find, setFind] = useState("");
  const [found, setFound] = useState<Person[] | null>(null);

  const reload = () => actions.loadNetwork().then(setNet, () => {});

  useRealtime((e) => {
    // Pushes sent while the socket was down are gone: reload
    if (e.t === "resync") reload();
    else if (e.t === "net") {
      setNet((n) => ({ ...apply(touch(n, e.person), e), counts: e.counts }));
      setFound((f) => f && refresh(f, e.person));
    }
    // Someone edited their profile: same person, new name / photo / headline / bio, wherever they're listed
    else if (e.t === "profile") {
      const edit = (p: Person) =>
        p.id === e.id
          ? { ...p, name: e.name, handle: e.handle, headline: e.headline, bio: e.bio, imageUrl: e.imageUrl }
          : p;
      setNet((n) => ({
        ...n,
        received: n.received.map(edit),
        sent: n.sent.map(edit),
        connections: n.connections.map(edit),
        suggestions: n.suggestions.map(edit),
      }));
      setFound((f) => f && f.map(edit));
    }
  });

  // Search everyone on the platform, debounced; a newer keystroke cancels an older request's result
  useEffect(() => {
    const q = find.trim();
    let live = true;
    const t = setTimeout(
      () => {
        if (q)
          actions.findPeople(q).then(
            (r) => live && setFound(r),
            () => live && setFound([]),
          );
        else setFound(null);
      },
      q ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [find]);

  /** Update the UI now, then call the server; on failure resync from the server. */
  async function act(p: Person, kind: NetEvent["kind"], dir: NetEvent["dir"], call: (id: string) => Promise<unknown>) {
    setBusy((s) => new Set(s).add(p.id));
    setNet((n) => apply(n, { kind, dir, person: p }));
    try {
      await call(p.id);
    } catch {
      toast("Couldn't update. Try again.", "error");
      await reload();
    } finally {
      setBusy((s) => {
        const next = new Set(s);
        next.delete(p.id);
        return next;
      });
    }
  }

  const accept = (p: Person) => act(p, "connect", "out", actions.acceptInvite);
  const ignore = (p: Person) => act(p, "uninvite", "out", actions.ignoreInvite);
  const invite = (p: Person) => act(p, "invite", "out", actions.connect);
  const withdraw = (p: Person) => act(p, "uninvite", "out", actions.withdrawInvite);
  /** "Not interested": gone from suggestions now and on every later visit. */
  const dismiss = (p: Person) => {
    setNet((n) => ({ ...n, suggestions: without(n.suggestions, p.id) }));
    actions.dismissSuggestion(p.id).catch(() => (toast("Couldn't update. Try again.", "error"), reload()));
  };
  const remove = async (p: Person) =>
    (await ask({
      title: `Remove ${p.name}?`,
      body: "They won't be notified. You can send a new invitation later.",
      confirm: "Remove connection",
      danger: true,
    })) && act(p, "disconnect", "out", actions.removeConnection);

  /** The one button that fits where you stand with this person. */
  function personAction(p: Person) {
    const off = busy.has(p.id);
    if (net.connections.some((c) => c.id === p.id))
      return (
        <span className={`${btn} text-muted`}>
          <Icon d={icons.check} size={14} />
          Connected
        </span>
      );
    if (net.sent.some((c) => c.id === p.id)) return <PendingButton disabled={off} onClick={() => withdraw(p)} />;
    if (net.received.some((c) => c.id === p.id))
      return (
        <button type="button" className={cn(btnPrimary, phoneCompact)} disabled={off} onClick={() => accept(p)}>
          Accept
        </button>
      );
    return (
      <button type="button" className={cn(btnOutline, phoneCompact)} disabled={off} onClick={() => invite(p)}>
        <Icon d={icons.connect} size={14} />
        Connect
      </button>
    );
  }

  const { counts } = net;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "grow", label: "Grow" },
    { id: "connections", label: "Connections" },
    { id: "invitations", label: "Invitations", count: net.received.length || undefined },
  ];
  const go = (t: Tab) => {
    setTab(t);
    setParam("tab", t === "grow" ? null : t);
  };
  const q = query.trim().toLowerCase();
  const matches = q
    ? net.connections.filter((p) => `${p.name} ${p.headline ?? ""}`.toLowerCase().includes(q))
    : net.connections;
  const connections = sort === "name" ? [...matches].sort((a, b) => a.name.localeCompare(b.name)) : matches;
  // "This week" / "Earlier" only for the newest-first order, and only once the browser knows the time
  const recent = sort === "recent" && weekAgo !== null && !q;
  const thisWeek = recent ? connections.filter((p) => p.at >= weekAgo) : [];
  const earlier = recent ? connections.filter((p) => p.at < weekAgo) : connections;

  // One live line under the title: who joined this week, else what's waiting on you
  const joined = weekAgo === null ? [] : net.connections.filter((p) => p.at >= weekAgo);
  const others = joined.length - 1;
  const pulse = joined.length ? (
    <>
      <span className="text-foreground">{joined[0].name}</span>
      {others > 0 && ` and ${others} other${others === 1 ? "" : "s"}`} joined your network this week
    </>
  ) : net.received.length ? (
    `${net.received.length} invitation${net.received.length === 1 ? "" : "s"} waiting for your reply`
  ) : null;

  const inviteActions = (p: Person) => (
    <>
      <button type="button" className={cn(btnGhost, phoneCompact)} disabled={busy.has(p.id)} onClick={() => ignore(p)}>
        Ignore
      </button>
      <button
        type="button"
        className={cn(btnPrimary, phoneCompact)}
        disabled={busy.has(p.id)}
        onClick={() => accept(p)}
      >
        Accept
      </button>
    </>
  );
  const connectionMenu = (p: Person) => (
    <Menu
      label={`More options for ${p.name}`}
      button={<Icon d={icons.more} size={16} />}
      className={`${btnGhost} px-2`}
      panelClassName="right-0 top-9 w-52"
    >
      <button
        type="button"
        role="menuitem"
        disabled={busy.has(p.id)}
        onClick={() => remove(p)}
        className={`${menuItem} text-danger`}
      >
        <Icon d={icons.close} size={14} /> Remove connection
      </button>
    </Menu>
  );

  return (
    <Arrivals>
      {/* The intro scrolls away; the tabs stay */}
      <header className="flex items-start justify-between gap-4 px-4 pb-4 pt-5">
        <div className="min-w-0">
          <h1 className="text-xl font-medium tracking-tight">My Network</h1>
          {pulse && <p className="mt-0.5 text-sm text-muted">{pulse}</p>}
          <dl className="mt-3 flex gap-4 whitespace-nowrap text-xs text-muted">
            {(["connections", "followers", "following"] as const).map((k) => (
              <div key={k} className="flex flex-row-reverse gap-1">
                <dt>{k}</dt>
                <dd className="font-medium tabular-nums text-foreground">{fmt(counts[k])}</dd>
              </div>
            ))}
          </dl>
        </div>
        {/* Newest connections' faces: who's in the network at a glance, and the way into the list */}
        {net.connections.length > 0 && (
          <button
            type="button"
            onClick={() => go("connections")}
            aria-label="See your connections"
            className="mt-0.5 flex shrink-0 items-center rounded-full outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {net.connections.slice(0, 3).map((p) => (
              <span key={p.id} className="-ml-1.5 rounded-full ring-2 ring-background first:ml-0">
                <Avatar name={p.name} src={p.imageUrl ?? undefined} size={32} />
              </span>
            ))}
            {counts.connections > 3 && (
              <span className="-ml-1.5 flex h-8 items-center rounded-full bg-surface-hover px-2.5 text-xs tabular-nums text-muted ring-2 ring-background">
                +{fmt(counts.connections - 3)}
              </span>
            )}
          </button>
        )}
      </header>
      <div className="sticky top-14 z-10 border-b border-border bg-background px-4 py-3 sm:top-0">
        <Tabs pill label="Network sections" tabs={tabs} value={tab} onChange={go} />
      </div>

      {tab === "grow" && (
        <>
          <div className="px-4 pt-4">
            <SearchField value={find} onChange={setFind} placeholder="Search people by name or headline" />
          </div>

          {find.trim() ? (
            <Section title="People" count={found?.length}>
              {found === null ? (
                <Loading label="Searching…">
                  {times(3, (i) => (
                    <PersonRowSkeleton key={i} i={i} />
                  ))}
                </Loading>
              ) : found.length === 0 ? (
                <Empty>No one matches “{find.trim()}”.</Empty>
              ) : (
                <People>
                  {found.map((p) => (
                    <Row key={p.id} person={p} meta={why(p) ?? ""}>
                      {personAction(p)}
                    </Row>
                  ))}
                </People>
              )}
            </Section>
          ) : (
            <>
              {/* Nothing to answer: no section at all, so People you may know leads */}
              {net.received.length > 0 && (
                <Section
                  title="Invitations"
                  count={net.received.length}
                  action={
                    net.received.length > 3 && (
                      <button type="button" className={`${btnGhost} -mr-2`} onClick={() => go("invitations")}>
                        See all
                      </button>
                    )
                  }
                >
                  <People>
                    {net.received.slice(0, 3).map((p) => (
                      <Row key={p.id} person={p} meta={stamped(why(p) ? `${why(p)} · ` : null, p.at)}>
                        {inviteActions(p)}
                      </Row>
                    ))}
                  </People>
                </Section>
              )}

              <Section title="People you may know" hint="From your connections and the posts you engage with">
                {net.suggestions.length === 0 ? (
                  <Empty>No suggestions right now. Check back as more people join.</Empty>
                ) : (
                  <>
                    <Cards>
                      {net.suggestions.slice(0, shown).map((p) => (
                        <SuggestionCard key={p.id} person={p} onDismiss={() => dismiss(p)}>
                          {personAction(p)}
                        </SuggestionCard>
                      ))}
                    </Cards>
                    {net.suggestions.length > shown && (
                      <div className="px-4 pt-2">
                        <button
                          type="button"
                          onClick={() => setShown((n) => n + 6)}
                          className={`${btnGhost} h-10 w-full`}
                        >
                          Show more people
                        </button>
                      </div>
                    )}
                  </>
                )}
              </Section>
            </>
          )}
        </>
      )}

      {tab === "connections" && (
        <>
          <div className="flex gap-2 px-4 pt-4">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={`Search ${fmt(counts.connections)} connection${counts.connections === 1 ? "" : "s"}`}
            />
            <div
              role="group"
              aria-label="Sort connections"
              className="flex shrink-0 gap-0.5 rounded-md bg-surface p-0.5 light:ring-1 light:ring-border"
            >
              {(
                [
                  ["recent", "Recent"],
                  ["name", "A–Z"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={sort === id}
                  onClick={() => setSort(id)}
                  className={`rounded-sm px-3 text-sm font-medium transition-colors ${sort === id ? "bg-surface-hover text-foreground shadow-(--elev-thumb) light:bg-background" : "text-muted hover:text-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {connections.length === 0 ? (
            <Empty>
              {q ? `No connections match “${query}”.` : "No connections yet. Start with People you may know."}
            </Empty>
          ) : (
            (
              [
                ["This week", thisWeek],
                [recent ? "Earlier" : null, earlier],
              ] as [string | null, Person[]][]
            )
              .filter(([, list]) => list.length > 0)
              .map(([label, list]) => (
                <section key={label ?? "all"} aria-label={label ?? "Connections"} className={label ? "" : "pt-2"}>
                  {label && <h2 className="px-4 pb-1 pt-5 text-xs font-medium text-muted">{label}</h2>}
                  <People>
                    {list.map((p) => (
                      <Row key={p.id} person={p} meta={stamped(`Connected `, p.at)}>
                        {connectionMenu(p)}
                      </Row>
                    ))}
                  </People>
                </section>
              ))
          )}
        </>
      )}

      {tab === "invitations" && (
        <>
          <Section title="Received" count={net.received.length}>
            {net.received.length === 0 ? (
              <Empty>No pending invitations.</Empty>
            ) : (
              <People>
                {net.received.map((p) => (
                  <Row key={p.id} person={p} meta={stamped(why(p) ? `${why(p)} · ` : null, p.at)}>
                    {inviteActions(p)}
                  </Row>
                ))}
              </People>
            )}
          </Section>
          <Section title="Sent" count={net.sent.length}>
            {net.sent.length === 0 ? (
              <Empty>No invitations waiting on a reply.</Empty>
            ) : (
              <People>
                {net.sent.map((p) => (
                  <Row key={p.id} person={p} meta={stamped(`Sent `, p.at)}>
                    <button
                      type="button"
                      className={cn(btnOutline, phoneCompact)}
                      disabled={busy.has(p.id)}
                      onClick={() => withdraw(p)}
                    >
                      Withdraw
                    </button>
                  </Row>
                ))}
              </People>
            )}
          </Section>
        </>
      )}
    </Arrivals>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover bg-surface px-3 text-muted transition-[border-color,box-shadow] focus-within:border-ring">
      <Icon d={icons.search} size={16} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted outline-none max-sm:text-base"
      />
    </label>
  );
}

/** Groups are spaced, not ruled: a title (and count, hint, action) over its list. */
function Section({
  title,
  count,
  hint,
  action,
  children,
}: {
  title: string;
  count?: number;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="pb-2">
      <div className="flex min-h-14 items-end justify-between gap-4 px-4 pb-2 pt-6">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">
            {title} {count !== undefined && <span className="font-normal tabular-nums text-muted">{count}</span>}
          </h2>
          {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A list of rows with the fluid hover highlight, as in Notifications and the nav rail. */
function People({ children }: { children: React.ReactNode }) {
  return <FluidList selector="[data-person]">{children}</FluidList>;
}

function Row({ person: p, meta, children }: { person: Person; meta: ReactNode; children: React.ReactNode }) {
  const blurb = p.headline || p.bio?.replace(/\s+/g, " ");
  const arrival = useArrival();
  return (
    // Dashed separators run edge to edge between rows; none after the last, and none touching a hovered row
    <li data-person className={`${fluidRow} flex items-center gap-3 px-4 py-3 ${arrival}`}>
      <Link
        href={profileHref(p)}
        aria-label={p.name}
        className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Avatar name={p.name} src={p.imageUrl ?? undefined} size={48} />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={profileHref(p)} className="block truncate text-sm font-medium hover:underline">
          {p.name}
        </Link>
        {blurb && <p className="truncate text-sm text-muted">{blurb}</p>}
        {meta && <p className="mt-0.5 truncate text-xs tabular-nums text-muted">{meta}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </li>
  );
}

/** The suggestion grid: one outline springs from card to card under the cursor, painted over them so it shows on filled cards. */
function Cards({ children }: { children: React.ReactNode }) {
  const grid = useRef<HTMLUListElement>(null);
  const hover = useFluidHover(grid, { selector: "[data-card]", axis: "xy", gapClick: false });
  return (
    <ul ref={grid} {...hover.handlers} className="relative grid grid-cols-2 gap-3 px-4 pt-1 sm:grid-cols-3">
      {children}
      <FluidHoverHighlight
        hover={hover}
        className="z-10 rounded-xl bg-foreground/[0.03] ring-1 ring-foreground/20 light:bg-foreground/[0.02]"
      />
    </ul>
  );
}

/** People you may know: a filled card with the face first, why we suggest them, and the one action. */
function SuggestionCard({
  person: p,
  onDismiss,
  children,
}: {
  person: Person;
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  const reason = why(p);
  const arrival = useArrival();
  return (
    <li
      data-card
      className={`relative flex min-w-0 flex-col items-center overflow-hidden rounded-xl bg-surface px-4 pb-4 text-center light:ring-1 light:ring-border ${arrival}`}
    >
      {/* Their profile banner, or the same hatch the profile page uses when they have none */}
      <div className={`-mx-4 h-16 self-stretch ${p.coverUrl ? "" : "cover-hatch"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- auth-gated R2 media, served by /api/media */}
        {p.coverUrl && <img src={p.coverUrl} alt="" loading="lazy" className="size-full object-cover" />}
      </div>
      <button
        type="button"
        title="Not interested"
        aria-label={`Dismiss ${p.name}`}
        onClick={onDismiss}
        className={`group absolute right-1 top-1 grid size-8 place-items-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-sm:size-10 ${
          p.coverUrl
            ? "text-white/85 drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)] hover:text-white"
            : "text-muted hover:text-foreground"
        }`}
      >
        <Icon d={icons.close} size={18} className="transition-transform duration-200 group-hover:rotate-90" />
      </button>
      <Link
        href={profileHref(p)}
        aria-label={p.name}
        className="-mt-8 rounded-full outline-none ring-[3px] ring-surface focus-visible:ring-ring"
      >
        <Avatar name={p.name} src={p.imageUrl ?? undefined} size={64} />
      </Link>
      <Link href={profileHref(p)} className="mt-3 block max-w-full truncate text-sm font-medium hover:underline">
        {p.name}
      </Link>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted">{p.headline || p.bio?.replace(/\s+/g, " ")}</p>
      <p className="mb-4 mt-2 h-4 text-xs tabular-nums text-muted">{reason}</p>
      <div className="mt-auto flex w-full [&>*]:w-full">{children}</div>
    </li>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="px-4 py-10 text-center text-sm text-muted">{children}</p>
);

/** An invitation you sent: reads "Pending", and says what a click does ("Withdraw") on hover or focus. */
export function PendingButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Invitation pending. Withdraw"
      className={cn(btnOutline, phoneCompact, "group min-w-[104px]")}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="flex items-center gap-1.5 group-hover:hidden group-focus-visible:hidden">
        <Icon d={icons.clock} size={14} />
        Pending
      </span>
      <span className="hidden items-center gap-1.5 group-hover:flex group-focus-visible:flex">
        <Icon d={icons.close} size={14} />
        Withdraw
      </span>
    </button>
  );
}
