"use client";

import { AnimatePresence } from "motion/react";
import Link from "@/components/link";
import { useEffect, useEffectEvent, useRef, useState, useId } from "react";
import * as actions from "@/app/dashboard/actions";
import {
  EXPORT_FORMATS,
  JOB_TYPES,
  LEVELS,
  LIMITS,
  MAX_RESUME_BYTES,
  POSTED,
  RESUME_TYPE,
  STATUSES,
  jobWhere,
  WORKPLACES,
  type AppStatus,
  type ExportFormat,
  type JobFilters,
  type MyJobsTab,
} from "@/lib/job-fields";
import { FITS, KINDS, screeningFacts, type Fit, type Kind } from "@/lib/screening/fields";
import type { SessionStatus } from "@/lib/screening/interview";
import type { Applicant, Job, JobPage } from "@/lib/jobs";
import { FluidList, fluidRow } from "@/lib/fluid-hover";
import { ScreeningBadge } from "./applicant-review";
import { field, Field } from "./form-field";
import { AboutCompany, JobFacts, Prose } from "./job-present";
import { ask, Menu, Modal, Select, Tabs, toast } from "./kit";
import { JobRowsSkeleton, Line, Loading, Skeleton, times } from "./skeleton";
import {
  ago,
  Avatar,
  btn,
  btnGhost,
  btnLg,
  btnOutline,
  btnPrimary,
  CompanyLogo,
  Icon,
  icons,
  menuItem,
  phoneIconAction,
  ErrorText,
} from "./ui";
import { useRealtime } from "./use-realtime";

type Tab = "search" | MyJobsTab;
type Contact = { email: string; phone: string };
/** What Easy Apply shows of the profile it sends. Null before onboarding. */
type ApplyProfile = {
  name: string;
  headline: string;
  imageUrl: string | null;
  handle: string;
  counts: { experience: number; education: number; projects: number; skills: number };
} | null;

const TABS: { id: Tab; label: string }[] = [
  { id: "search", label: "Search" },
  { id: "saved", label: "Saved" },
  { id: "applied", label: "Applied" },
  { id: "posted", label: "Posted" },
];
const EMPTY: Record<Tab, string> = {
  search: "No open jobs yet. Be the first to post one.",
  saved: "Jobs you save show up here.",
  applied: "Jobs you apply to show up here.",
  posted: "Jobs you post show up here.",
};

const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong");

function posted(ms: number) {
  const a = ago(ms);
  return a === "now" ? "Just now" : /^\d/.test(a) ? `${a} ago` : a;
}
const where = (j: Job) => jobWhere(j.location, j.workplace);
/** Cache key for a tab's list: Search depends on its filters, the others don't. */
const listKey = (t: Tab, f: JobFilters) => (t === "search" ? `search:${JSON.stringify(f)}` : t);
const applicantsText = (n: number) => (n === 0 ? "Be an early applicant" : `${n} applicant${n === 1 ? "" : "s"}`);

/**
 * Jobs, in the feed column: search with LinkedIn's core filters, saved/applied/posted lists, and a job's
 * details opening under the search in place of the list. Live via /api/realtime.
 */
export function Jobs({
  viewerId,
  initialTab,
  initial,
  initialFilters,
  initialSelected,
  contact: initialContact,
  profile,
}: {
  viewerId: string;
  initialTab: Tab;
  initial: JobPage;
  initialFilters: JobFilters;
  initialSelected: Job | null;
  contact: Contact;
  profile: ApplyProfile;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [filters, setFilters] = useState(initialFilters);
  const [byId, setById] = useState<Record<string, Job>>(() =>
    Object.fromEntries([...initial.jobs, ...(initialSelected ? [initialSelected] : [])].map((j) => [j.id, j])),
  );
  const [list, setList] = useState({ ids: initial.jobs.map((j) => j.id), next: initial.next });
  const [selectedId, setSelectedId] = useState(initialSelected?.id ?? null);
  const [loading, setLoading] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [applying, setApplying] = useState(false);
  const [contact, setContact] = useState(initialContact);
  const [applicants, setApplicants] = useState<Record<string, Applicant[]>>({});
  const sentinel = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const listScroll = useRef(0);
  // Each tab's last list (Search: per filter set), so going back to a tab is instant and refreshes underneath
  const lists = useRef<Record<string, { ids: string[]; next: string | null }>>({
    [listKey(initialTab, initialFilters)]: { ids: initial.jobs.map((j) => j.id), next: initial.next },
  });

  const merge = (jobs: Job[]) => setById((m) => ({ ...m, ...Object.fromEntries(jobs.map((j) => [j.id, j])) }));
  const patch = (id: string, fn: (j: Job) => Partial<Job>) =>
    setById((m) => (m[id] ? { ...m, [id]: { ...m[id], ...fn(m[id]) } } : m));

  /** Shareable URL for what's on screen; replaceState keeps Back meaning "leave Jobs". */
  function syncUrl(t: Tab, f: JobFilters, id: string | null) {
    const entries = Object.entries({ tab: t === "search" ? null : t, ...(t === "search" ? f : {}), id });
    const qs = new URLSearchParams(entries.filter((e): e is [string, string] => !!e[1]));
    history.replaceState(null, "", qs.size ? `?${qs}` : location.pathname);
  }

  /** Newest request wins, so fast filter changes never show stale results. */
  async function load(t: Tab, f: JobFilters, append = false, quiet = false) {
    const n = ++request.current;
    if (!quiet) setLoading(true);
    try {
      const res =
        t === "search"
          ? await actions.loadJobs(f, append ? (list.next ?? undefined) : undefined)
          : { jobs: await actions.loadMyJobs(t), next: null };
      if (n !== request.current) return;
      merge(res.jobs);
      setList((l) => {
        const next = {
          ids: append
            ? [...l.ids, ...res.jobs.map((j) => j.id).filter((id) => !l.ids.includes(id))]
            : res.jobs.map((j) => j.id),
          next: res.next,
        };
        lists.current[listKey(t, f)] = next;
        return next;
      });
      if (!append && t === "search") setFresh(0);
    } catch {
      // keep what's on screen; the next visibility resync retries
    } finally {
      if (n === request.current) setLoading(false);
    }
  }

  function switchTab(t: Tab) {
    setTab(t);
    setSelectedId(null);
    const cached = lists.current[listKey(t, filters)];
    setList(cached ?? { ids: [], next: null });
    syncUrl(t, filters, null);
    load(t, filters, false, !!cached);
  }

  function applyFilters(f: JobFilters) {
    setFilters(f);
    setSelectedId(null);
    syncUrl("search", f, null);
    load("search", f);
  }

  /** Open a job in place of the list, and come back to the same scroll position. */
  function choose(id: string | null) {
    if (id) listScroll.current = window.scrollY;
    setSelectedId(id);
    syncUrl(tab, filters, id);
    requestAnimationFrame(() => window.scrollTo({ top: id ? 0 : listScroll.current }));
  }

  async function refreshApplicants(jobId: string) {
    const list = await actions.loadApplicants(jobId);
    setApplicants((a) => ({ ...a, [jobId]: list }));
  }

  useRealtime((e) => {
    // Pushes sent while the socket was down are gone: reload what's on screen
    if (e.t === "resync") load(tab, filters);
    else if (e.t === "job" && e.posterId !== viewerId) setFresh((n) => n + 1);
    else if (e.t === "jobstat")
      patch(e.id, (j) => ({ applicants: e.applicants, closedAt: e.closed ? (j.closedAt ?? Date.now()) : null }));
    else if (e.t === "app" && e.applicantId === viewerId)
      patch(e.jobId, (j) => ({ application: { status: e.status, at: j.application?.at ?? Date.now() } }));
    else if (e.t === "app" && applicants[e.jobId]) refreshApplicants(e.jobId).catch(() => {});
  });

  const loadMore = useEffectEvent(() => {
    if (list.next && !loading && !selectedId) load(tab, filters, true);
  });
  useEffect(() => {
    if (!sentinel.current) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && loadMore(), { rootMargin: "400px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, []);

  async function toggleSave(j: Job) {
    patch(j.id, () => ({ saved: !j.saved }));
    try {
      const { saved } = await actions.toggleSaveJob(j.id);
      patch(j.id, () => ({ saved }));
    } catch {
      patch(j.id, () => ({ saved: j.saved }));
    }
  }

  async function setClosed(j: Job, closed: boolean) {
    if (
      closed &&
      !(await ask({
        title: "Close this job?",
        body: "It stops accepting applications and leaves search. You can reopen it later.",
        confirm: "Close job",
      }))
    )
      return;
    patch(j.id, () => ({ closedAt: closed ? Date.now() : null }));
    await actions.setJobClosed(j.id, closed).catch(() => patch(j.id, () => ({ closedAt: j.closedAt })));
  }

  async function remove(j: Job) {
    if (
      !(await ask({
        title: "Delete this job?",
        body: `“${j.title}” and all its applications are deleted for good. This can't be undone.`,
        confirm: "Delete job",
      }))
    )
      return;
    try {
      await actions.deleteJob(j.id);
      setList((l) => ({ ...l, ids: l.ids.filter((id) => id !== j.id) }));
      choose(null);
      toast("Job deleted");
    } catch {
      toast("Couldn't delete the job", "error");
    }
  }

  const ids = list.ids.filter((id) => byId[id]);
  const shown = selectedId ? byId[selectedId] : undefined;
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <>
      <header className="sticky top-14 z-10 border-b border-border bg-background sm:top-0">
        <div className="flex h-14 items-center justify-between px-4">
          <h1 className="text-sm font-medium">Jobs</h1>
          <Link href="/dashboard/jobs/post" className={`${btnOutline} ${phoneIconAction} h-10 sm:h-8`}>
            <Icon d={icons.plus} size={14} />
            <span className="max-sm:sr-only">Post a job</span>
          </Link>
        </div>
        <Tabs
          label="Job lists"
          tabs={TABS}
          value={tab}
          onChange={(t) => (tab !== t ? switchTab(t) : shown && choose(null))}
        />
      </header>

      {tab === "search" && <SearchForm filters={filters} onChange={applyFilters} hasFilters={hasFilters} />}

      {shown && (
        <>
          <button
            type="button"
            onClick={() => choose(null)}
            className="flex h-10 w-full items-center gap-1.5 border-b border-border px-4 text-sm text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <Icon d={icons.back} size={16} />
            Back to results
          </button>
          <JobDetail
            key={shown.id}
            job={shown}
            mine={shown.poster.id === viewerId}
            applicants={applicants[shown.id]}
            onApply={() => setApplying(true)}
            onSave={() => toggleSave(shown)}
            onClose={(c) => setClosed(shown, c)}
            onLoadApplicants={() => refreshApplicants(shown.id)}
            onStatus={async (a, status) => {
              setApplicants((m) => ({
                ...m,
                [shown.id]: m[shown.id].map((x) => (x.id === a.id ? { ...x, status } : x)),
              }));
              await actions.setApplicationStatus(shown.id, a.id, status).catch(() => refreshApplicants(shown.id));
            }}
            onDelete={() => remove(shown)}
          />
        </>
      )}

      {/* Stays mounted while a job is open so infinite scroll and the list position survive */}
      <div className={shown ? "hidden" : undefined}>
        {tab === "search" && fresh > 0 && (
          <button
            type="button"
            onClick={() => load("search", filters)}
            className="h-10 w-full border-b border-border text-sm text-link transition-colors hover:bg-surface-hover"
          >
            Show {fresh} new job{fresh === 1 ? "" : "s"}
          </button>
        )}
        {ids.length === 0 ? (
          loading ? (
            <JobRowsSkeleton />
          ) : (
            <p className="px-4 py-10 text-center text-sm text-muted">
              {tab === "search" && hasFilters ? "No jobs match these filters." : EMPTY[tab]}
            </p>
          )
        ) : (
          <FluidList selector="[data-job]" className="border-b border-border">
            {ids.map((id) => (
              <JobRow
                key={id}
                job={byId[id]}
                mine={byId[id].poster.id === viewerId}
                onOpen={() => choose(id)}
                onSave={() => toggleSave(byId[id])}
              />
            ))}
          </FluidList>
        )}
        <div ref={sentinel} className="h-px" />
        {loading && ids.length > 0 && <JobRowsSkeleton n={2} />}
      </div>

      <AnimatePresence>
        {applying && shown && (
          <ApplyDialog
            job={shown}
            contact={contact}
            profile={profile}
            onClose={() => setApplying(false)}
            onApplied={(job, c) => {
              merge([job]);
              setContact(c);
              setApplying(false);
              toast(`Application sent to ${job.company}`);
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function SearchForm({
  filters,
  onChange,
  hasFilters,
}: {
  filters: JobFilters;
  onChange: (f: JobFilters) => void;
  hasFilters: boolean;
}) {
  const [q, setQ] = useState(filters.q ?? "");
  const [loc, setLoc] = useState(filters.loc ?? "");
  const selects = [
    { key: "posted", label: "Date posted", opts: POSTED },
    { key: "workplace", label: "Workplace", opts: WORKPLACES },
    { key: "type", label: "Job type", opts: JOB_TYPES },
    { key: "level", label: "Experience", opts: LEVELS },
  ] as const;

  return (
    <form
      className="space-y-2 border-b border-border px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        onChange({ ...filters, q: q.trim() || undefined, loc: loc.trim() || undefined });
      }}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="flex h-10 min-w-0 items-center gap-2 rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover px-3 text-muted transition-[border-color,box-shadow] focus-within:border-ring sm:flex-[3]">
          <Icon d={icons.search} size={16} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Title, skill or company"
            aria-label="Keyword"
            className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted outline-none sm:text-sm"
          />
        </label>
        <label className="flex h-10 min-w-0 items-center gap-2 rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover px-3 text-muted transition-[border-color,box-shadow] focus-within:border-ring sm:flex-[2]">
          <Icon d={icons.pin} size={16} />
          <input
            type="search"
            value={loc}
            onChange={(e) => setLoc(e.target.value)}
            placeholder="Location"
            aria-label="Location"
            className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted outline-none sm:text-sm"
          />
        </label>
        <button type="submit" className={`${btnPrimary} ${btnLg} w-full sm:w-auto`}>
          Search
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selects.map(({ key, label, opts }) => (
          <Select
            key={key}
            aria-label={label}
            value={filters[key] ?? ""}
            onChange={(v) => onChange({ ...filters, [key]: v || undefined })}
            options={[{ value: "", label }, ...Object.entries(opts).map(([value, l]) => ({ value, label: l }))]}
            className={`h-10 rounded-md border px-3 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 ${filters[key] ? "border-link bg-link/10 text-foreground" : "border-line-control hover:border-line-control-hover bg-background text-muted hover:text-foreground"}`}
          />
        ))}
        {hasFilters && (
          <button
            type="button"
            className="h-10 px-2 text-xs text-muted hover:text-foreground sm:h-8"
            onClick={() => {
              setQ("");
              setLoc("");
              onChange({});
            }}
          >
            Reset
          </button>
        )}
      </div>
    </form>
  );
}

/** A real link (Ctrl/⌘-click opens the job in a new tab); a plain click opens it in place. Save sits on the row, like LinkedIn. */
function JobRow({ job: j, mine, onOpen, onSave }: { job: Job; mine: boolean; onOpen: () => void; onSave: () => void }) {
  const tag = j.closedAt
    ? "Closed"
    : j.application
      ? j.application.status === "submitted"
        ? "Applied"
        : STATUSES[j.application.status]
      : mine
        ? "Your job"
        : j.saved
          ? "Saved"
          : null;
  return (
    <li data-job className={fluidRow}>
      {!mine && (
        <button
          type="button"
          aria-label={j.saved ? `Unsave ${j.title}` : `Save ${j.title}`}
          title={j.saved ? "Unsave" : "Save"}
          aria-pressed={j.saved}
          onClick={onSave}
          className={`${btnGhost} absolute right-2 top-1 z-[1] h-10 w-10 px-0 sm:right-3 sm:top-1.5 sm:h-8 sm:w-auto sm:px-2 ${j.saved ? "text-foreground" : ""}`}
        >
          <Icon d={icons.bookmark} size={16} className={j.saved ? "fill-current" : ""} />
        </button>
      )}
      <Link
        href={`/dashboard/jobs?id=${j.id}`}
        data-in-place
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen();
        }}
        className={`flex w-full items-start gap-3 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${mine ? "" : "pr-14"}`}
      >
        <CompanyLogo name={j.company} src={j.page?.logoUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-link">{j.title}</p>
          <p className="mt-0.5 truncate text-sm">{j.company}</p>
          <p className="mt-0.5 truncate text-xs text-muted">{where(j)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted" suppressHydrationWarning>
            {tag && <span className="font-medium text-foreground">{tag} ·</span>}
            {posted(j.createdAt)}
            {j.applicants > 0 && <span>· {applicantsText(j.applicants)}</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}

function JobDetail({
  job: j,
  mine,
  applicants,
  onApply,
  onSave,
  onClose,
  onLoadApplicants,
  onStatus,
  onDelete,
}: {
  job: Job;
  mine: boolean;
  applicants?: Applicant[];
  onApply: () => void;
  onSave: () => void;
  onClose: (closed: boolean) => void;
  onLoadApplicants: () => Promise<void>;
  onStatus: (a: Applicant, s: AppStatus) => void;
  onDelete: () => void;
}) {
  const [view, setView] = useState<"details" | "applicants">("details");
  // Phones: a sticky Apply / Save bar once the main buttons scroll out of view (LinkedIn mobile)
  const actionsRef = useRef<HTMLDivElement>(null);
  const [actionsGone, setActionsGone] = useState(false);
  const canApply = !mine && !j.application && !j.closedAt;

  useEffect(() => {
    const el = actionsRef.current;
    if (!el || !canApply) return;
    const io = new IntersectionObserver(([e]) => setActionsGone(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, [canApply]);

  async function share() {
    const url = `${location.origin}/job/${j.id}`; // public page; members are sent on to the app
    if (navigator.share) await navigator.share({ url, title: `${j.title} at ${j.company}` }).catch(() => {});
    else {
      await navigator.clipboard.writeText(url).then(
        () => toast("Link copied"),
        () => toast("Couldn't copy the link", "error"),
      );
    }
  }

  function showApplicants() {
    setView("applicants");
    if (!applicants) onLoadApplicants().catch(() => {});
  }

  return (
    <article className="border-b border-border">
      <div className="space-y-4 border-b border-border p-4">
        <div className="flex items-center gap-2 text-sm">
          <CompanyLogo name={j.company} src={j.page?.logoUrl} size={28} />
          {j.page ? (
            <Link
              href={`/company/${j.page.slug}`}
              className="min-w-0 truncate font-medium hover:underline underline-offset-2"
            >
              {j.company}
            </Link>
          ) : (
            <span className="min-w-0 truncate font-medium">{j.company}</span>
          )}
          {j.page?.verified && (
            <span
              title="The poster verified they work here"
              className="flex shrink-0 items-center gap-1 text-xs text-success"
            >
              <Icon d={icons.verified} size={14} />
              Verified
            </span>
          )}
        </div>
        <div>
          <h2 className="font-display text-xl font-normal text-balance break-words">{j.title}</h2>
          <p className="mt-1 text-sm text-muted" suppressHydrationWarning>
            {where(j)} · {posted(j.createdAt)} · {applicantsText(j.applicants)}
          </p>
        </div>
        <div ref={actionsRef} className="flex flex-wrap items-center gap-2">
          {mine ? (
            <>
              <button
                type="button"
                className={`${j.closedAt ? btnPrimary : btnOutline} h-10 sm:h-8`}
                onClick={() => onClose(!j.closedAt)}
              >
                {j.closedAt ? "Reopen job" : "Close job"}
              </button>
              <Link href={`/dashboard/jobs/${j.id}/edit`} className={`${btnOutline} h-10 sm:h-8`}>
                <Icon d={icons.edit} size={14} />
                Edit
              </Link>
              <button type="button" className={`${btnGhost} h-10 hover:text-danger sm:h-8`} onClick={onDelete}>
                <Icon d={icons.trash} size={14} />
                Delete
              </button>
              {j.closedAt && <span className="text-sm text-muted">No longer accepting applications</span>}
            </>
          ) : j.application ? (
            <span className={`${btn} border border-border text-muted`} suppressHydrationWarning>
              <Icon d={icons.check} size={14} />
              Applied {posted(j.application.at).toLowerCase()} · {STATUSES[j.application.status]}
            </span>
          ) : j.closedAt ? (
            <span className="text-sm text-muted">No longer accepting applications</span>
          ) : (
            <button type="button" className={`${btnPrimary} h-10 w-full sm:h-8 sm:w-auto`} onClick={onApply}>
              Easy Apply
            </button>
          )}
          {!mine && (
            <button
              type="button"
              className={`${btnOutline} h-10 flex-auto sm:h-8 sm:flex-none`}
              aria-pressed={j.saved}
              onClick={onSave}
            >
              <Icon d={icons.bookmark} size={14} className={j.saved ? "fill-current" : ""} />
              {j.saved ? "Saved" : "Save"}
            </button>
          )}
          <button type="button" className={`${btnGhost} h-10 flex-auto sm:h-8 sm:flex-none`} onClick={share}>
            <Icon d={icons.share} size={14} />
            Share
          </button>
        </div>
        {j.interview && (mine || j.application) && <InterviewPanel interview={j.interview} mine={mine} />}
      </div>

      {view === "details" && <JobFacts job={j} />}

      {mine && (
        <div className="border-b border-border">
          <Tabs
            label="Job views"
            tabs={[
              { id: "details", label: "Details" },
              { id: "applicants", label: "Applicants", count: j.applicants },
            ]}
            value={view}
            onChange={(v) => (v === "applicants" ? showApplicants() : setView(v))}
          />
        </div>
      )}

      {view === "applicants" ? (
        <Applicants jobId={j.id} screening={j.interview?.kind ?? null} list={applicants} onStatus={onStatus} />
      ) : (
        <>
          <section className="border-b border-border p-4">
            <h3 className="mb-3 text-sm font-medium">Meet the hiring team</h3>
            <div className="flex items-center gap-3">
              <Avatar name={j.poster.name} src={j.poster.imageUrl ?? undefined} size={40} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {j.poster.name}
                  {mine && <span className="font-normal text-muted"> · You</span>}
                </p>
                <p className="truncate text-xs text-muted">{j.poster.headline ?? "Job poster"}</p>
              </div>
            </div>
          </section>
          <section className={`p-4 ${j.page ? "border-b border-border" : ""}`}>
            <h3 className="mb-3 text-sm font-medium">About the job</h3>
            <div className="space-y-3 break-words text-sm leading-relaxed text-foreground/90">
              <Prose text={j.description} />
            </div>
          </section>
          {j.page && <AboutCompany name={j.company} page={j.page} />}
        </>
      )}

      {canApply && actionsGone && (
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 flex gap-2 border-t border-border bg-background px-4 py-3 sm:hidden">
          <button type="button" className={`${btnPrimary} ${btnLg} flex-1`} onClick={onApply}>
            Easy Apply
          </button>
          <button type="button" className={`${btnOutline} ${btnLg}`} aria-pressed={j.saved} onClick={onSave}>
            <Icon d={icons.bookmark} size={14} className={j.saved ? "fill-current" : ""} />
            {j.saved ? "Saved" : "Save"}
          </button>
        </div>
      )}
    </article>
  );
}

function Applicants({
  jobId,
  screening,
  list,
  onStatus,
}: {
  jobId: string;
  screening: Kind | null;
  list?: Applicant[];
  onStatus: (a: Applicant, s: AppStatus) => void;
}) {
  if (!list)
    return (
      <Loading label="Loading applicants…" className="divide-y divide-border">
        {times(3, (i) => (
          <div key={i} className="flex gap-3 p-4">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Line className="text-sm" w={["40%", "32%", "46%"][i]} />
                  <Line className="text-xs" w={["60%", "48%", "55%"][i]} />
                </div>
                <Skeleton className="h-8 w-28" />
              </div>
              <Line className="text-xs" w="50%" />
              <Line className="text-xs" w="24%" />
            </div>
          </div>
        ))}
      </Loading>
    );
  if (list.length === 0)
    return <p className="p-4 text-sm text-muted">No applicants yet. New ones show up here as they apply.</p>;
  return <ApplicantList jobId={jobId} screening={screening} list={list} onStatus={onStatus} />;
}

type Stage = "all" | "viewed" | "shortlisted" | "rejected";
const STAGES: { id: Stage; label: string }[] = [
  { id: "all", label: "All" },
  { id: "viewed", label: "Under review" },
  { id: "shortlisted", label: STATUSES.shortlisted },
  { id: "rejected", label: STATUSES.rejected },
];
const stageOf = (a: Applicant): Stage => (a.status === "submitted" ? "viewed" : (a.status as Stage));

/** Pipeline view (LinkedIn Recruiter / Greenhouse): filter by stage with counts, optionally rank by interview score. */
function ApplicantList({
  jobId,
  screening,
  list,
  onStatus,
}: {
  jobId: string;
  screening: Kind | null;
  list: Applicant[];
  onStatus: (a: Applicant, s: AppStatus) => void;
}) {
  const [stage, setStage] = useState<Stage>("all");
  const completed = list.filter((a) => a.interview?.status === "done").length;
  const [byScore, setByScore] = useState(false);
  const scored = list.some((a) => a.interview?.score != null);
  const shown = list
    .filter((a) => stage === "all" || stageOf(a) === stage)
    .sort((a, b) => (byScore ? (b.interview?.score ?? -1) - (a.interview?.score ?? -1) : 0));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        {STAGES.map((s) => {
          const n = s.id === "all" ? list.length : list.filter((a) => stageOf(a) === s.id).length;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={stage === s.id}
              onClick={() => setStage(s.id)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-xs font-medium press sm:h-8 outline-none focus-visible:ring-2 focus-visible:ring-ring ${stage === s.id ? "border-link bg-link/10 text-foreground" : "border-line-control hover:border-line-control-hover text-muted hover:text-foreground"}`}
            >
              {s.label}
              <span className="tabular-nums">{n}</span>
            </button>
          );
        })}
        {scored && (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={byScore}
              onChange={(e) => setByScore(e.target.checked)}
              className="size-4"
            />
            Sort by score
          </label>
        )}
      </div>
      {screening && (
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          <p className="text-xs text-muted">
            <span className="font-medium tabular-nums text-foreground">{completed}</span> of {list.length} completed
          </p>
          {completed > 0 && (
            <Menu
              label="Export completed applicants"
              className={`${btnOutline} h-10 sm:h-8`}
              panelClassName="right-0 top-full mt-1 w-44"
              button={
                <>
                  <Icon d={icons.download} size={14} />
                  Export
                  <Icon d="chevronDown" size={14} className="menu-chevron text-muted" />
                </>
              }
            >
              {(Object.keys(EXPORT_FORMATS) as ExportFormat[]).map((f) => (
                <a key={f} role="menuitem" href={`/api/jobs/${jobId}/export?format=${f}`} download className={menuItem}>
                  <Icon d={icons.file} size={14} />
                  {EXPORT_FORMATS[f]}
                </a>
              ))}
            </Menu>
          )}
        </div>
      )}
      {shown.length === 0 && <p className="p-4 text-sm text-muted">No applicants in this stage.</p>}
      <ul className="divide-y divide-border">
        {shown.map((a) => (
          <li key={a.id} className="flex gap-3 p-4">
            <Avatar name={a.name} src={a.imageUrl ?? undefined} size={40} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={applicantHref(jobId, a.id)}
                    className="block truncate text-sm font-medium hover:underline underline-offset-2"
                  >
                    {a.name}
                  </Link>
                  {a.headline && <p className="truncate text-xs text-muted">{a.headline}</p>}
                  {screening && <ScreeningBadge a={a} />}
                </div>
                <Select
                  aria-label={`Status for ${a.name}`}
                  value={a.status === "submitted" ? "viewed" : a.status}
                  onChange={(v) => onStatus(a, v as AppStatus)}
                  options={(["viewed", "shortlisted", "rejected"] as const).map((s) => ({
                    value: s,
                    label: s === "viewed" ? "Under review" : STATUSES[s],
                  }))}
                  className="h-10 shrink-0 rounded-md border border-line-control hover:border-line-control-hover bg-surface px-2 text-xs font-medium shadow-(--elev-control) outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
                  panelClassName="left-auto right-0"
                />
              </div>
              <p className="flex flex-wrap gap-x-3 text-xs text-muted" suppressHydrationWarning>
                <a href={`mailto:${a.email}`} className="text-link hover:underline underline-offset-2">
                  {a.email}
                </a>
                {a.phone && (
                  <a href={`tel:${a.phone}`} className="hover:text-foreground">
                    {a.phone}
                  </a>
                )}
                <span>Applied {posted(a.at).toLowerCase()}</span>
              </p>
              {a.note && <p className="whitespace-pre-wrap break-words text-sm text-foreground/90">{a.note}</p>}
              {a.resumeKey && (
                <a
                  href={`/api/media/${a.resumeKey}`}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-link hover:underline underline-offset-2"
                >
                  <Icon d={icons.file} size={14} />
                  Attached resume
                </a>
              )}
              <Link href={applicantHref(jobId, a.id)} className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                {a.interview && (
                  <>
                    <span className="font-medium">{KINDS[a.interview.kind]}:</span>
                    {a.interview.status === "done" && a.interview.score !== null ? (
                      <span>
                        <span className="font-medium tabular-nums">{a.interview.score}/100</span>
                        {a.interview.fit && (
                          <span className={FIT_TONE[a.interview.fit]}> · {FITS[a.interview.fit]}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted">{IV_STATUS[a.interview.status]}</span>
                    )}
                    <span className="text-muted">·</span>
                  </>
                )}
                <span className="font-medium text-link hover:underline underline-offset-2">
                  View profile &amp; application
                </span>
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function ApplyDialog({
  job,
  contact,
  profile,
  onClose,
  onApplied,
}: {
  job: Job;
  contact: Contact;
  profile: ApplyProfile;
  onClose: () => void;
  onApplied: (j: Job, c: Contact) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formId = useId();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      let resumeKey = ""; // optional: the profile is always sent
      if (file) {
        const res = await fetch("/api/uploads", {
          method: "PUT",
          headers: { "Content-Type": RESUME_TYPE },
          body: file,
        });
        const data = (await res.json()) as { key?: string; error?: string };
        if (!res.ok || !data.key) throw new Error(data.error ?? "Upload failed");
        resumeKey = data.key;
      }
      const c = { email: String(fd.get("email")), phone: String(fd.get("phone")) };
      const r = await actions.applyToJob(job.id, { ...c, resumeKey, note: fd.get("note") });
      if ("error" in r) throw new Error(r.error);
      onApplied(r.job, c);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  function pick(f: File | undefined) {
    setError("");
    if (!f) return setFile(null);
    if (f.type !== RESUME_TYPE) return setError("Resume must be a PDF");
    if (f.size > MAX_RESUME_BYTES) return setError("Resume must be 5 MB or smaller");
    setFile(f);
  }

  return (
    <Modal
      title={`Apply to ${job.company}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={`${btnGhost} ${btnLg}`} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            aria-busy={busy}
            type="submit"
            form={formId}
            className={`${btnPrimary} ${btnLg}`}
            disabled={busy || !profile}
          >
            Submit application
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4 px-6 pb-6 pt-3">
        <p className="text-sm text-muted">
          {job.title} · {where(job)}
        </p>
        {profile ? (
          <ProfileLoaded p={profile} />
        ) : (
          <p role="alert" className="rounded-xl border border-border p-3 text-sm">
            Finish your profile first: it&apos;s what {job.company} sees.{" "}
            <Link href="/onboarding" className="font-medium text-link hover:underline underline-offset-2">
              Set it up
            </Link>
          </p>
        )}
        <Field label="Email">
          <input
            name="email"
            type="email"
            required
            maxLength={LIMITS.email}
            defaultValue={contact.email}
            autoComplete="email"
            className={field}
          />
        </Field>
        <Field label="Phone" hint="optional">
          <input
            name="phone"
            type="tel"
            maxLength={LIMITS.phone}
            defaultValue={contact.phone}
            autoComplete="tel"
            className={field}
          />
        </Field>
        <div className="space-y-1.5">
          <span className="text-sm font-medium">
            Resume<span className="font-normal text-muted"> · optional</span>
          </span>
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2.5">
            <Icon d={icons.file} size={18} className="text-muted" />
            <span className="min-w-0 flex-1 truncate text-sm">
              {file ? file.name : <span className="text-muted">Attach a PDF alongside your profile</span>}
            </span>
            {file ? (
              <button type="button" className={`${btnGhost} h-10 sm:h-8`} onClick={() => setFile(null)}>
                Remove
              </button>
            ) : (
              <label className={`${btnOutline} h-10 sm:h-8`}>
                Upload PDF
                <input
                  type="file"
                  accept={RESUME_TYPE}
                  className="sr-only"
                  onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))}
                />
              </label>
            )}
          </div>
          <p className="text-xs text-muted">Up to 5 MB. Your profile is sent either way.</p>
        </div>
        <Field label="Why you're a fit" hint="optional">
          <textarea name="note" rows={4} maxLength={LIMITS.note} className={`${field} h-auto resize-none py-2`} />
        </Field>
        {error && <ErrorText>{error}</ErrorText>}
      </form>
    </Modal>
  );
}

/** The profile Easy Apply sends, confirmed as loaded, with a link to check it. */
function ProfileLoaded({ p }: { p: NonNullable<ApplyProfile> }) {
  const n = (k: number, one: string) => k > 0 && `${k} ${one}${k === 1 ? "" : "s"}`;
  const counts = [
    n(p.counts.experience, "role"),
    n(p.counts.education, "school"),
    n(p.counts.projects, "project"),
    n(p.counts.skills, "skill"),
  ].filter(Boolean);
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-success">
        <Icon d={icons.check} size={14} />
        Profile loaded successfully
      </p>
      <div className="flex items-center gap-3">
        <Avatar name={p.name} src={p.imageUrl ?? undefined} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{p.name}</p>
          {p.headline && <p className="truncate text-xs text-muted">{p.headline}</p>}
          {counts.length > 0 && <p className="truncate text-xs text-muted">{counts.join(" · ")}</p>}
        </div>
        <a
          href={`/in/${p.handle}/resume`}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 text-xs font-medium text-link hover:underline underline-offset-2"
        >
          Review
        </a>
      </div>
      <p className="text-xs text-muted">
        The recruiter sees this profile as it is now: experience, education, projects and skills.
      </p>
    </div>
  );
}

const dateTime = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Poster: the shared link and password to hand out (applicants also get them by email). Applicant: their way in. */
function InterviewPanel({ interview: iv, mine }: { interview: NonNullable<Job["interview"]>; mine: boolean }) {
  const [copied, setCopied] = useState(false);
  const link = iv.slug ? `${typeof location === "undefined" ? "" : location.origin}/interview/${iv.slug}` : "";
  const [now] = useState(Date.now);
  const closed = iv.deadline <= now;
  const finished = iv.status === "processing" || iv.status === "done" || iv.status === "failed";
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="space-y-3 rounded-xl border border-border p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{KINDS[iv.kind]}</p>
          <p className="text-xs text-muted" suppressHydrationWarning>
            {screeningFacts(iv.kind, iv.questions, iv.minutes)} · {closed ? "Closed" : "Open until"}{" "}
            {dateTime(iv.deadline)}
          </p>
        </div>
        {!mine && finished && (
          <span className="inline-flex items-center gap-1 text-xs text-success">
            <Icon d={icons.check} size={14} />
            Completed
          </span>
        )}
      </div>
      {mine && link && (
        <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 text-xs">
          <dt className="text-muted">Link</dt>
          <dd className="min-w-0 truncate font-mono" suppressHydrationWarning>
            {link}
          </dd>
          <button type="button" className={`${btnGhost} h-10 sm:h-8`} onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </dl>
      )}
      {(mine || (!finished && !closed)) && (
        <p className="text-xs text-muted">
          {mine
            ? "Every applicant is emailed the link with their own candidate ID and password when they apply. Results show under Applicants."
            : "We emailed you the link with your own candidate ID and password. Check your inbox (and spam) for the email from Hirely AI."}
        </p>
      )}
    </section>
  );
}

const IV_STATUS: Record<SessionStatus, string> = {
  verified: "Invited, not started",
  onboarded: "Not started yet",
  live: "In progress",
  processing: "Evaluating…",
  done: "Completed",
  failed: "Evaluation failed",
};
const FIT_TONE: Record<Fit, string> = { strong: "text-success", moderate: "text-foreground", weak: "text-danger" };

const applicantHref = (jobId: string, applicantId: string) => `/dashboard/jobs/${jobId}/applicants/${applicantId}`;
