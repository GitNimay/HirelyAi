"use client";

import Link from "next/link";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import * as actions from "@/app/dashboard/actions";
import { RECOMMENDATIONS } from "@/lib/ai-interview/labels";
import type { AiReport } from "@/lib/ai-interview/evaluator";
import { FITS, KINDS, NOTICE, type Fit } from "@/lib/screening/fields";
import type { Applicant } from "@/lib/jobs";
import type { InterviewResult, SessionStatus } from "@/lib/screening/interview";
import { FormSection } from "./form-field";
import { Tabs } from "./kit";
import { btnOutline, btnPrimary, Icon, icons } from "./ui";

export { FormSection };

const dateTime = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const IV_STATUS: Record<SessionStatus, string> = {
  verified: "Invited, not started",
  onboarded: "Not started yet",
  live: "In progress",
  processing: "Evaluating…",
  done: "Completed",
  failed: "Evaluation failed",
};
const FIT_TONE: Record<Fit, string> = { strong: "text-success", moderate: "text-foreground", weak: "text-danger" };

/** Where the applicant stands on the screening: applied but not taken, part-way, or completed. */
export function ScreeningBadge({ a }: { a: Pick<Applicant, "interview"> }) {
  const done = a.interview?.status === "done";
  return (
    <span className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${done ? "text-success" : "text-muted"}`}>
      <Icon d={done ? icons.check : icons.clock} size={14} />
      {done ? "Interview completed" : "Interview pending"}
    </span>
  );
}

/** Applicant page: switch between the profile they sent and the application itself (note + screening), so recruiters don't scroll past one to reach the other. */
export function ApplicantViews({ profile, application }: { profile: React.ReactNode; application: React.ReactNode }) {
  const [view, setView] = useState<"profile" | "application">(profile ? "profile" : "application");
  return (
    <>
      <div className="sticky top-28 z-10 border-b border-border bg-background/80 backdrop-blur sm:top-14">
        <Tabs
          label="Applicant views"
          fill
          tabs={[
            { id: "profile", label: "Profile" },
            { id: "application", label: "Application" },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      {view === "profile"
        ? (profile ?? <p className="px-4 py-5 text-sm text-muted">No profile shared.</p>)
        : application}
    </>
  );
}

/** One measure as a labelled track with a filled bar; a native meter for screen readers. Bars animate on mount unless reduced motion is on. */
function ScoreBar({ label, value }: { label: string; value: number }) {
  const reduce = useReducedMotion();
  const tone = value >= 75 ? "bg-success" : value >= 50 ? "bg-foreground/70" : "bg-danger";
  return (
    <div className="grid grid-cols-[6.5rem_1fr_2.25rem] items-center gap-3 text-sm">
      <span className="text-muted">{label}</span>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="h-1.5 overflow-hidden rounded-full bg-surface-hover"
      >
        <motion.div
          className={`h-full rounded-full ${tone}`}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: reduce ? 0 : 0.6, ease: "easeOut" }}
        />
      </div>
      <span className="text-right font-medium tabular-nums">{value}</span>
    </div>
  );
}

/** Applicant page: onboarding answers, then the AI verdict and transcript (voice) or the score and every answer (MCQ). */
export function ApplicantInterview({
  jobId,
  applicantId,
  initial,
}: {
  jobId: string;
  applicantId: string;
  initial: InterviewResult;
}) {
  const [r, setR] = useState(initial);
  const [retrying, setRetrying] = useState(false);
  const p = r.profile;
  const rep = r.report;

  async function retry() {
    setRetrying(true);
    setR((await actions.retryInterview(jobId, applicantId).catch(() => null)) ?? r);
    setRetrying(false);
  }

  return (
    <>
      {p && (
        <FormSection
          title={`${KINDS[r.kind]}: onboarding`}
          hint={`What the candidate entered before the ${r.kind === "mcq" ? "test" : "call"}.`}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm sm:gap-x-6">
            {(
              [
                ["Name", p.name],
                [
                  "Phone",
                  p.phone && (
                    <a href={`tel:${p.phone}`} className="hover:underline underline-offset-2">
                      {p.phone}
                    </a>
                  ),
                ],
                ["City", p.city],
                ["Current role", p.role],
                ["Experience", `${p.years} yr${p.years === 1 ? "" : "s"}`],
                ["Notice period", NOTICE[p.notice]],
                [
                  "Profile link",
                  p.link && (
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-link hover:underline underline-offset-2"
                    >
                      {p.link}
                    </a>
                  ),
                ],
              ] as const
            ).map(
              ([k, v]) =>
                v && (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="min-w-0">{v}</dd>
                  </div>
                ),
            )}
          </dl>
        </FormSection>
      )}

      {r.kind === "mcq" ? (
        <McqResult r={r} />
      ) : r.kind === "ai" ? (
        <AiSummary r={r} jobId={jobId} applicantId={applicantId} />
      ) : (
        <>
          <FormSection
            title="AI evaluation"
            hint={r.startedAt ? `Interview taken ${dateTime(r.startedAt)}` : undefined}
          >
            {rep ? (
              <div className="space-y-5 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-xl font-medium tabular-nums">
                    {rep.score}
                    <span className="text-sm font-normal text-muted">/100</span>
                  </p>
                  <p
                    className={`inline-flex h-6 shrink-0 items-center rounded-full border border-border px-2.5 text-xs font-medium ${FIT_TONE[rep.fit]}`}
                  >
                    {FITS[rep.fit]}
                  </p>
                </div>
                {rep.summary && (
                  <p title={rep.summary} className="line-clamp-2 leading-relaxed text-foreground/90">
                    {rep.summary}
                  </p>
                )}
                {/* older reports have no part scores: their bars are hidden */}
                {(rep.resumeFit != null || rep.roleFit != null) && (
                  <div className="space-y-2">
                    {rep.resumeFit != null && <ScoreBar label="Resume fit" value={rep.resumeFit} />}
                    {rep.roleFit != null && <ScoreBar label="Role fit" value={rep.roleFit} />}
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["Strengths", rep.strengths, "text-success"],
                      ["Concerns", rep.concerns, "text-danger"],
                    ] as const
                  ).map(([title, list, tone]) => (
                    <div key={title}>
                      <p className={`mb-1 text-xs font-medium ${tone}`}>{title}</p>
                      {list.length > 0 ? (
                        <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                          {list.map((x) => (
                            <li key={x}>{x}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-muted">None noted.</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : r.status === "failed" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p className="text-muted">The AI evaluation didn&apos;t finish. The transcript is saved.</p>
                <button
                  aria-busy={retrying}
                  type="button"
                  className={`${btnOutline} h-10 sm:h-8`}
                  onClick={retry}
                  disabled={retrying}
                >
                  Retry evaluation
                </button>
              </div>
            ) : (
              <p className="text-sm text-muted">{IV_STATUS[r.status]}</p>
            )}
          </FormSection>

          <FormSection title="Full transcript">
            {r.transcript.length > 0 ? (
              <details className="group text-sm">
                <summary className="cursor-pointer text-link underline-offset-2 hover:underline">
                  <span className="group-open:hidden">Show transcript ({r.transcript.length} lines)</span>
                  <span className="hidden group-open:inline">Hide transcript</span>
                </summary>
                <ol className="mt-4 space-y-3">
                  {r.transcript.map((l, i) => (
                    <li
                      key={i}
                      className={`max-w-[85%] rounded-lg px-3 py-2 ${l.role === "agent" ? "bg-surface" : "ml-auto border border-border"}`}
                    >
                      <p className="mb-0.5 text-xs font-medium text-muted">
                        {l.role === "agent" ? "Interviewer" : "Candidate"}
                      </p>
                      <p className="whitespace-pre-wrap leading-relaxed">{l.text}</p>
                    </li>
                  ))}
                </ol>
              </details>
            ) : (
              <p className="text-sm text-muted">No transcript yet.</p>
            )}
          </FormSection>
        </>
      )}
    </>
  );
}

/** AI interview on the applicant page: the headline numbers and the way into the full report (replay, evidence). */
function AiSummary({ r, jobId, applicantId }: { r: InterviewResult; jobId: string; applicantId: string }) {
  const ai = (r.report as AiReport | null)?.ai;
  const claims = r.ai?.plan?.claims ?? [];
  const results = r.ai?.state?.claims ?? {};
  return (
    <FormSection title="AI interview" hint={r.startedAt ? `Taken ${dateTime(r.startedAt)}` : undefined}>
      <div className="space-y-4 text-sm">
        {ai ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xl font-medium tabular-nums">
              {ai.overall?.toFixed(1) ?? "–"}
              <span className="text-sm font-normal text-muted">/5</span>
            </p>
            {ai.recommendation && (
              <p className="inline-flex h-6 items-center rounded-full border border-border px-2.5 text-xs font-medium">
                {RECOMMENDATIONS[ai.recommendation]}
              </p>
            )}
            {ai.integrity.level !== "none" && (
              <p className={`text-xs font-medium ${ai.integrity.level === "high" ? "text-danger" : "text-muted"}`}>
                Integrity: {ai.integrity.level}
              </p>
            )}
          </div>
        ) : (
          <p className="text-muted">{IV_STATUS[r.status]}</p>
        )}
        {r.report?.summary && <p className="leading-relaxed text-foreground/90">{r.report.summary}</p>}
        {claims.length > 0 && (
          <p className="text-xs text-muted">
            Resume claims:{" "}
            {(["verified", "vague", "contradicted", "not_reached"] as const)
              .map(
                (s) =>
                  [
                    s,
                    claims.filter((c) => (results[c.id]?.status ?? (r.status === "done" ? "not_reached" : "")) === s)
                      .length,
                  ] as const,
              )
              .filter(([, n]) => n)
              .map(([s, n]) => `${n} ${s.replace("_", " ")}`)
              .join(" · ") || "not probed yet"}
          </p>
        )}
        {r.status !== "verified" && r.status !== "onboarded" && (
          <Link
            href={`/report/${jobId}/${applicantId}`}
            target="_blank"
            rel="noopener"
            className={`${btnPrimary} h-10 sm:h-8`}
          >
            Open full report
          </Link>
        )}
      </div>
    </FormSection>
  );
}

const LETTERS = "ABCDEF";

/** MCQ result: the score, then each question with the candidate's pick against the key. */
function McqResult({ r }: { r: InterviewResult }) {
  const rep = r.report;
  return (
    <>
      <FormSection title="Test result" hint={r.startedAt ? `Taken ${dateTime(r.startedAt)}` : undefined}>
        {rep ? (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <p className="text-xl font-medium tabular-nums">
              {rep.score}
              <span className="text-sm font-normal text-muted">/100</span>
            </p>
            <p
              className={`inline-flex h-6 shrink-0 items-center rounded-full border border-border px-2.5 text-xs font-medium ${FIT_TONE[rep.fit]}`}
            >
              {FITS[rep.fit]}
            </p>
            <p className="text-muted">{rep.summary}</p>
          </div>
        ) : (
          <p className="text-sm text-muted">{IV_STATUS[r.status]}</p>
        )}
      </FormSection>
      {r.review.length > 0 && (
        <FormSection title="Answers">
          <ol className="space-y-4">
            {r.review.map((q, i) => {
              const right = q.picked === q.answer;
              return (
                <li key={i} className="space-y-2 rounded-lg border border-border p-3 text-sm">
                  <p className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-medium whitespace-pre-wrap break-words">
                      {i + 1}. {q.q}
                    </span>
                    <span
                      className={`shrink-0 text-xs font-medium ${q.picked < 0 ? "text-muted" : right ? "text-success" : "text-danger"}`}
                    >
                      {q.picked < 0 ? "Skipped" : right ? "Correct" : "Wrong"}
                    </span>
                  </p>
                  <ul className="space-y-1">
                    {q.options.map((o, k) => (
                      <li
                        key={k}
                        className={`flex gap-2 rounded-md px-2 py-1 ${k === q.answer ? "bg-success/10 text-success" : k === q.picked ? "bg-danger/10 text-danger" : "text-muted"}`}
                      >
                        <span className="w-4 shrink-0 font-medium">{LETTERS[k]}</span>
                        <span className="min-w-0 break-words">{o}</span>
                        {k === q.picked && <span className="ml-auto shrink-0 text-xs">their answer</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        </FormSection>
      )}
    </>
  );
}
