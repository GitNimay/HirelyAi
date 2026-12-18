"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { JOB_TYPES, LEVELS, LIMITS, STATUSES, WORKPLACES } from "@/lib/job-fields";
import { FITS, fitFor, INTERVIEW, KINDS } from "@/lib/screening/fields";
import { Field, field, FormSection } from "../form-field";
import { Avatar, btnGhost, btnLg, btnPrimary, CompanyLogo, Icon, icons } from "../ui";
import { Logo, Orb, useReducedMotion } from "../hero-screens/shared";

/* The six product views of the Steps pane. Each reproduces a real app screen with the app's own classes, labels and
   icons: post-job-form.tsx (describe, publish), company.tsx (verify), jobs.tsx's pipeline (applications, shortlist),
   screening/voice.tsx (interview) and applicant-review.tsx (the AI evaluation). Entrance animation is CSS keyed on
   [data-on] (set by the pane while the step is open), so it replays every time the step opens; transform/opacity
   only. Outside `no-preference` motion nothing animates and the end state shows. `--d` is a per-element delay in ms. */

export const svStyles = `
@media (prefers-reduced-motion: no-preference) {
  [data-on] .sv-in { animation: sv-in 420ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-fade { animation: sv-fade 300ms ease-out both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-pop { animation: sv-pop 380ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-slide { animation: sv-slide 480ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-out { animation: sv-out 220ms ease-out both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-press { animation: sv-press 320ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-bar { animation: sv-bar 600ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-rank { animation: sv-rank 600ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-halo { animation: sv-halo 800ms ease-out 2 both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-scroll { animation: sv-scroll 600ms cubic-bezier(.23,1,.32,1) both; animation-delay: calc(var(--d,0) * 1ms) }
  [data-on] .sv-caret { animation: sv-caret 1s steps(1) infinite }
}
.sv-out, .sv-halo { opacity: 0 }
.sv-scroll { transform: translateY(var(--y, 0px)) }
@keyframes sv-in { from { opacity: 0; transform: translateY(8px) } }
@keyframes sv-fade { from { opacity: 0 } }
@keyframes sv-pop { from { opacity: 0; transform: scale(.85) } }
@keyframes sv-slide { from { opacity: 0; transform: translateX(28px) } }
@keyframes sv-out { from { opacity: 1 } to { opacity: 0 } }
@keyframes sv-press { 40% { transform: scale(.95) } }
@keyframes sv-bar { from { transform: scaleX(0) } }
@keyframes sv-rank { from { transform: translateY(var(--from)) } }
@keyframes sv-halo { from { opacity: .8; transform: scale(.85) } to { opacity: 0; transform: scale(1.35) } }
@keyframes sv-scroll { from { transform: none } }
@keyframes sv-caret { 50% { opacity: 0 } }
`;

const d = (ms: number) => ({ "--d": ms }) as CSSProperties;
const rank = (from: number, ms: number) => ({ "--from": `${from}px`, "--d": ms }) as CSSProperties;
type V = { on: boolean };

/** Text typed in after `delay` ms, ~`cps` characters a second; the full text when motion is reduced or the step is closed */
function useTyped(text: string, on: boolean, delay: number, cps: number) {
  const reduced = useReducedMotion();
  const live = on && reduced === false;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!live) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const t = setTimeout(() => {
      let i = 0;
      id = setInterval(() => {
        setN(++i);
        if (i >= text.length) clearInterval(id);
      }, 1000 / cps);
    }, delay);
    return () => {
      clearTimeout(t);
      clearInterval(id);
      setN(0);
    };
  }, [live, text, delay, cps]);
  return live ? text.slice(0, n) : text;
}

/** A number that counts up from 0 once the step opens */
function Count({ to, on, delay }: { to: number; on: boolean; delay: number }) {
  const reduced = useReducedMotion();
  const live = on && reduced === false;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const t = setTimeout(() => {
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / 700);
        setN(Math.round(to * (1 - (1 - p) ** 3)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
      setN(0);
    };
  }, [live, to, delay]);
  return <>{live ? n : to}</>;
}

/** The sticky page header every dashboard sub-page has: back arrow and title */
const AppBar = ({ title }: { title: string }) => (
  <header className="flex h-14 shrink-0 items-center gap-4 border-b border-border px-4">
    <span className="-ml-1.5 flex size-8 items-center justify-center text-muted">
      <Icon d={icons.back} size={18} />
    </span>
    <h4 className="text-sm font-medium">{title}</h4>
  </header>
);

const Chevron = () => <Icon d="chevronDown" size={16} className="shrink-0 text-muted" />;
const Box = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`${field} flex items-center gap-2 ${className}`}>{children}</div>
);
const Toast = ({ children, at }: { children: ReactNode; at: number }) => (
  <div className="pointer-events-none absolute inset-x-0 bottom-28 flex justify-center px-4">
    <div
      style={d(at)}
      className="sv-in flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm shadow-(--shadow-pop)"
    >
      <Icon d={icons.check} size={14} className="text-success" />
      {children}
    </div>
  </div>
);
/** A tab as kit.tsx's TabLabel draws it: bold when on, with the bg-link bar under the label */
const TabLbl = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <span className={`relative flex h-full items-center gap-1.5 ${on ? "font-medium text-foreground" : "text-muted"}`}>
    {children}
    {on && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-link" />}
  </span>
);
const FIT_TONE = { strong: "text-success", moderate: "text-foreground", weak: "text-danger" } as const;

/** Brings `target` to the top of the view: the form scrolls like the real page does. `--y` is measured, so it holds at any width. */
function useScrollTo(gap: number) {
  const wrap = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const w = wrap.current;
    const t = target.current;
    if (!w || !t) return;
    const set = () => w.style.setProperty("--y", `${-Math.max(0, t.offsetTop - gap)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(w);
    return () => ro.disconnect();
  }, [gap]);
  return [wrap, target] as const;
}

/* 1. components/post-job-form.tsx: Role, Workplace, Details, then Description scrolling in, the text typing with the real counter */
const JD =
  "About the role\nOwn the services behind our payments API.\n\nRequirements:\n- 5+ years building services in Go or Java\n- Has designed APIs used by outside developers";

export function DescribeView({ on }: V) {
  const title = useTyped("Senior Backend Engineer", on, 250, 30);
  const desc = useTyped(JD, on, 1900, 55);
  const [wrap, target] = useScrollTo(0);
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <AppBar title="Post a job" />
      <div className="min-h-0 flex-1 overflow-hidden">
        <div ref={wrap} className="sv-scroll relative" style={d(1250)}>
          <FormSection title="Role">
            <Field label="Job title">
              <Box>
                <span className="min-w-0 truncate">{title}</span>
                <span className="sv-caret -ml-1.5 h-4 w-px shrink-0 bg-foreground" />
              </Box>
            </Field>
            <Field label="Company" hint="pages where you verified your work email">
              <Box className="justify-between bg-surface">
                Northwind Labs
                <Chevron />
              </Box>
            </Field>
          </FormSection>
          <FormSection title="Workplace">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Workplace type">
                <Box className="justify-between bg-surface">
                  {WORKPLACES.hybrid}
                  <Chevron />
                </Box>
              </Field>
              <Field label="Location">
                <Box className="text-muted">City, country</Box>
              </Field>
            </div>
          </FormSection>
          <FormSection title="Details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job type">
                <Box className="justify-between bg-surface">
                  {JOB_TYPES["full-time"]}
                  <Chevron />
                </Box>
              </Field>
              <Field label="Experience level">
                <Box className="justify-between bg-surface">
                  {LEVELS["mid-senior"]}
                  <Chevron />
                </Box>
              </Field>
            </div>
            <Field label="Salary" hint="optional">
              <Box className="text-muted">$120k–$150k / year</Box>
            </Field>
          </FormSection>
          <div ref={target}>
            <FormSection
              title="Description"
              hint="Responsibilities, requirements, skills and benefits. Short lines ending in “:” become headings; lines starting with “-” or “1.” become lists."
            >
              <div className="flex h-10 px-2 text-sm">
                <span className="flex px-3">
                  <TabLbl on>Write</TabLbl>
                </span>
                <span className="flex px-3">
                  <TabLbl on={false}>Preview</TabLbl>
                </span>
              </div>
              <div className={`${field} grid h-auto py-2 leading-relaxed *:[grid-area:1/1]`}>
                <span className="invisible whitespace-pre-wrap" aria-hidden>
                  {JD}
                </span>
                <span className="whitespace-pre-wrap">{desc}</span>
              </div>
              <p className="text-right text-xs tabular-nums text-muted">
                {desc.length < 50
                  ? `${50 - desc.length} more characters needed`
                  : `${desc.length} / ${LIMITS.description}`}
              </p>
            </FormSection>
          </div>
        </div>
      </div>
    </div>
  );
}

/* 2. components/company.tsx: sticky bar, header, the verify link turning into "You work here (verified)" */
export function VerifyView() {
  return (
    <div className="relative h-full overflow-hidden">
      <header className="flex h-14 items-center gap-4 border-b border-border px-4">
        <span className="-ml-1.5 flex size-8 items-center justify-center text-muted">
          <Icon d={icons.back} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-sm font-medium leading-tight">Northwind Labs</h4>
          <p className="text-xs text-muted">Company page</p>
        </div>
      </header>
      <div className="h-14 bg-gradient-to-br from-surface-hover to-surface" />
      <div className="px-4">
        <div className="flex items-end justify-between gap-3">
          <div className="-mt-10 rounded-xl border-4 border-background bg-background">
            <CompanyLogo name="Northwind Labs" size={80} />
          </div>
          <span className={`${btnPrimary} mb-1`}>
            <Icon d={icons.plus} size={14} />
            Follow
          </span>
        </div>
        <div className="mt-3">
          <h5 className="flex items-center gap-1.5 font-display text-xl leading-tight">
            Northwind Labs
            <span className="shrink-0 text-link">
              <Icon d={icons.verified} size={18} />
            </span>
          </h5>
          <p className="mt-1 text-sm">Payments infrastructure for growing businesses.</p>
          <p className="mt-1 text-sm text-muted">Financial services · Bengaluru, India · 312 followers</p>
        </div>
        <div className="mt-3 grid text-sm *:[grid-area:1/1]">
          <span className="sv-out flex items-center gap-1 text-muted" style={d(1100)}>
            <Icon d={icons.verified} size={14} />
            Work here? Verify your @northwindlabs.com email
          </span>
          <span className="sv-in flex items-center gap-1 text-success" style={d(1200)}>
            <Icon d={icons.check} size={14} />
            You work here (verified)
          </span>
        </div>
      </div>
      <nav className="mt-3 flex border-b border-border text-sm">
        {["About", "Posts", "Jobs (1)", "People"].map((t, i) => (
          <span key={t} className="flex h-12 flex-1 items-center justify-center">
            <TabLbl on={i === 0}>{t}</TabLbl>
          </span>
        ))}
      </nav>
      <Toast at={1500}>Verified with p***@northwindlabs.com</Toast>
    </div>
  );
}

/* 3. components/post-job-form.tsx: the Screening radios (voice picked), Questions, Deadline and the Post job footer */
const SCREENING = [
  ["None", "Applications only"],
  ["AI voice interview", `${INTERVIEW.seconds / 60}-min spoken Q&A, AI graded`],
  ["MCQ test", "Timed, auto-graded"],
  ["AI interview", "Live technical interview: resume, coding, system design"],
];
const Radio = ({ on }: { on: boolean }) => (
  <span
    className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px] ${on ? "border-foreground bg-foreground" : "border-muted"}`}
  >
    {on && <span className="size-1.5 rounded-full bg-background" />}
  </span>
);

export function PublishView() {
  const [wrap, target] = useScrollTo(8);
  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <AppBar title="Post a job" />
      <div className="min-h-0 flex-1 overflow-hidden">
        <div ref={wrap} className="sv-scroll relative pb-28" style={d(1500)}>
          <FormSection
            title="Screening"
            hint="Optional. Applicants get a link and their own candidate ID and password by email and take it online before the deadline. Pick one."
          >
            <div className="grid gap-2 sm:grid-cols-2">
              {SCREENING.map(([label, sub], i) => {
                const card = (sel: boolean) => (
                  <>
                    <Radio on={sel} />
                    <span className="min-w-0">
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-muted">{sub}</span>
                    </span>
                  </>
                );
                // "None" starts selected and hands over to "AI voice interview": two overlays crossfade
                return (
                  <div
                    key={label}
                    className="relative flex items-start gap-2.5 rounded-xl border border-border p-3 text-sm"
                  >
                    {card(false)}
                    {i < 2 && (
                      <span
                        className={`${i ? "sv-fade" : "sv-out"} absolute -inset-px flex items-start gap-2.5 rounded-xl border border-foreground bg-surface p-3`}
                        style={d(500)}
                      >
                        {card(true)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div ref={target} className="sv-in space-y-4" style={d(750)}>
              <Field label="Questions" hint={`one per line, up to ${INTERVIEW.maxQuestions}`}>
                <div className={`${field} h-32 whitespace-pre-line py-2 leading-relaxed text-muted`}>
                  {
                    "Walk me through a project you're proud of.\nHow do you debug a slow page?\nWhy are you interested in this role?"
                  }
                </div>
              </Field>
              <Field label="Deadline" hint="the job closes after this">
                <Box className="justify-between sm:w-64">
                  12/20/2026, 06:00 PM
                  <Icon d={icons.calendar} size={16} className="shrink-0 text-muted" />
                </Box>
              </Field>
            </div>
          </FormSection>
          <div className="flex items-center justify-end gap-2 border-b border-border px-4 py-3">
            <span className={`${btnGhost} ${btnLg}`}>Cancel</span>
            <span className={`${btnPrimary} ${btnLg} sv-press`} style={d(2300)}>
              Post job
            </span>
          </div>
        </div>
      </div>
      <Toast at={2650}>Job posted</Toast>
    </div>
  );
}

/* The pipeline rows of jobs.tsx's applicant list, shared by Applications and Shortlist */
type Cand = { name: string; headline: string; at: string; score: number; status: string };
const CANDS: Cand[] = [
  { name: "Kwame Mensah", headline: "Software Engineer at Paystack", at: "1h", score: 78, status: "Under review" },
  { name: "Aarav Mehta", headline: "Senior Backend Engineer at Razorpay", at: "2m", score: 92, status: "Shortlisted" },
  { name: "Sofia Lindqvist", headline: "Platform Engineer at Klarna", at: "18m", score: 86, status: "Shortlisted" },
];
const StatusSelect = ({ children }: { children: string }) => (
  <span className="flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 text-xs">
    {children}
    <Chevron />
  </span>
);
const Pill = ({ on, children, n }: { on?: boolean; children: string; n: number }) => (
  <span
    className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${on ? "border-link bg-link/10 text-foreground" : "border-line-control text-muted"}`}
  >
    {children}
    <span className="tabular-nums">{n}</span>
  </span>
);

/* 4. jobs.tsx applicant pipeline: stage pills, completed count (no Export until one is done), rows sliding in */
export function ApplicationsView() {
  const rows = [CANDS[1], CANDS[2], CANDS[0]];
  return (
    <div className="h-full overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Pill on n={3}>
          All
        </Pill>
        <Pill n={3}>Under review</Pill>
        <Pill n={0}>{STATUSES.shortlisted}</Pill>
        <Pill n={0}>{STATUSES.rejected}</Pill>
      </div>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <p className="text-xs text-muted">
          <span className="font-medium tabular-nums text-foreground">0</span> of 3 completed
        </p>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((a, i) => (
          <li key={a.name} className="sv-slide flex gap-3 p-4" style={d(250 + i * 260)}>
            <Avatar name={a.name} size={40} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.name}</p>
                  <p className="truncate text-xs text-muted">{a.headline}</p>
                  <span className="mt-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                    <Icon d={icons.clock} size={14} />
                    Interview pending
                  </span>
                </div>
                <StatusSelect>Under review</StatusSelect>
              </div>
              <p className="flex flex-wrap gap-x-3 text-xs text-muted">
                <span className="text-link">{a.name.split(" ")[0].toLowerCase()}@mail.com</span>
                <span>Applied {a.at} ago</span>
              </p>
              <p className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="font-medium">{KINDS.voice}:</span>
                <span className="text-muted">Invited, not started</span>
                <span className="text-muted">·</span>
                <span className="font-medium text-link">View profile &amp; application</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* 5. screening/voice.tsx Live inside StepFrame: the call card, the orb speaking then listening, captions appearing */
export function InterviewView({ on }: V) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const live = on && reduced === false;
  const [heard, setHeard] = useState(false);
  useEffect(() => {
    const orb = ref.current?.querySelector("[data-anim=orb]");
    const send = (detail: object) => {
      orb?.dispatchEvent(new CustomEvent("orb", { detail }));
    };
    if (!live) {
      send({ state: "listening", paused: reduced !== false });
      return;
    }
    send({ state: "composing", paused: false });
    const t = setTimeout(() => {
      send({ state: "listening" });
      setHeard(true);
    }, 1500);
    return () => {
      clearTimeout(t);
      setHeard(false);
    };
  }, [live, reduced]);
  const state = live && !heard ? "speaking" : "listening";
  return (
    <div ref={ref} className="h-full overflow-hidden">
      <header className="flex h-16 items-center justify-between px-4">
        <span className="flex items-center gap-2.5">
          <Logo />
          <span className="text-sm font-medium tracking-tight">Hirely AI</span>
        </span>
        <span className="flex items-center gap-3">
          <span className="text-muted">Northwind Labs</span>
          <span className="flex size-8 items-center justify-center rounded-md border border-border text-muted">
            <Icon d={icons.moon} size={16} />
          </span>
        </span>
      </header>
      <div className="border-t border-dashed border-border px-4 pt-4">
        <p className="mb-2 text-xs text-muted">Step 5 of 5 · Interview</p>
        <div className="flex flex-col items-center gap-4 border border-border bg-background p-5 text-center">
          <div className="flex w-full items-center justify-between border-b border-border pb-3 text-xs text-muted">
            <span className="flex items-center gap-2">
              <span className="size-2 animate-pulse rounded-full bg-danger motion-reduce:animate-none" />
              Live
            </span>
            <span className="tabular-nums">3:42 left</span>
          </div>
          <div className="relative flex size-32 items-center justify-center">
            <span
              className="sv-halo absolute inset-4 rounded-full border-[1.5px] border-foreground/20"
              style={d(150)}
            />
            <Orb state="listening" className="flex items-center justify-center" scale="scale-150" />
          </div>
          <div className="w-full space-y-3">
            <p className="text-sm font-medium">{state === "speaking" ? "Speaking" : "Listening"}</p>
            <p className="sv-in text-sm leading-relaxed text-balance" style={d(250)}>
              Tell me about a time you had to ship something with a hard deadline. What did you cut, and why?
            </p>
            <p className="sv-in text-sm text-muted" style={d(1700)}>
              You: Last quarter we had a launch tied to a partner event, so we cut the admin dashboard and kept the API.
            </p>
          </div>
          <span className="inline-flex h-10 w-full items-center justify-center rounded-md border border-danger/50 px-4 text-sm font-medium text-danger">
            End interview
          </span>
        </div>
      </div>
    </div>
  );
}

/* 6. jobs.tsx "Sort by score" pipeline rows ranking into order, over applicant-review.tsx's AI evaluation */
const BARS = [
  ["Resume fit", 88],
  ["Role fit", 94],
] as const;
const ROW = 84;

export function ShortlistView({ on }: V) {
  // Rows start in applied order (Kwame, Aarav, Sofia) and slide to score order
  const from = [ROW, ROW, -2 * ROW];
  return (
    <div className="h-full overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Pill on n={3}>
          All
        </Pill>
        <Pill n={1}>Under review</Pill>
        <Pill n={2}>{STATUSES.shortlisted}</Pill>
        <Pill n={0}>{STATUSES.rejected}</Pill>
        <span className="ml-auto flex items-center gap-2 text-xs text-muted">
          <span className="grid size-4 place-items-center rounded-[4px] bg-foreground text-background">
            <Icon d={icons.check} size={12} />
          </span>
          Sort by score
        </span>
      </div>
      <ul className="divide-y divide-border">
        {[CANDS[1], CANDS[2], CANDS[0]].map((a, i) => {
          const fit = fitFor(a.score);
          return (
            <li
              key={a.name}
              className="sv-rank relative flex items-center gap-3 bg-background px-4"
              style={{ ...rank(from[i], 350), height: ROW }}
            >
              <Avatar name={a.name} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{a.name}</p>
                <p className="truncate text-xs text-muted">{a.headline}</p>
                <p className="truncate pt-1 text-xs">
                  <span className="font-medium">{KINDS.voice}: </span>
                  <span className="font-medium tabular-nums">
                    <Count to={a.score} on={on} delay={300} />
                    /100
                  </span>
                  <span className={FIT_TONE[fit]}> · {FITS[fit]}</span>
                </p>
              </div>
              <StatusSelect>{a.status}</StatusSelect>
            </li>
          );
        })}
      </ul>
      <div className="sv-in space-y-4 border-t border-border px-4 py-4 text-sm" style={d(1000)}>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xl font-medium tabular-nums">
            <Count to={92} on={on} delay={1000} />
            <span className="text-sm font-normal text-muted">/100</span>
          </p>
          <p className="inline-flex h-6 items-center rounded-sm border border-border px-2.5 text-xs font-medium text-success">
            {FITS[fitFor(92)]}
          </p>
        </div>
        <div className="space-y-2">
          {BARS.map(([label, v]) => (
            <div key={label} className="grid grid-cols-[6.5rem_1fr_2.25rem] items-center gap-3">
              <span className="text-muted">{label}</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
                <div
                  className="sv-bar h-full origin-left rounded-full bg-success"
                  style={{ ...d(1150), width: `${v}%` }}
                />
              </div>
              <span className="text-right font-medium tabular-nums">{v}</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          {(
            [
              ["Strengths", "text-success", "Clear rate limiting design"],
              ["Concerns", "text-danger", "Light on on-call experience"],
            ] as const
          ).map(([t, tone, x]) => (
            <div key={t}>
              <p className={`mb-1 text-xs font-medium ${tone}`}>{t}</p>
              <ul className="list-disc pl-4 text-foreground/90">
                <li>{x}</li>
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const VIEWS: { pane: string; View: (p: V) => ReactNode }[] = [
  { pane: "hire-excellence.n1m35h.in/dashboard/jobs/post", View: DescribeView },
  { pane: "hire-excellence.n1m35h.in/company/northwind-labs", View: VerifyView },
  { pane: "hire-excellence.n1m35h.in/dashboard/jobs/post", View: PublishView },
  { pane: "hire-excellence.n1m35h.in/dashboard/jobs", View: ApplicationsView },
  { pane: "hire-excellence.n1m35h.in/interview", View: InterviewView },
  { pane: "hire-excellence.n1m35h.in/dashboard/jobs", View: ShortlistView },
];
