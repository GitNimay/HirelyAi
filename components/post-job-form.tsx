"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useState } from "react";
import * as actions from "@/app/dashboard/actions";
import { levelForJob, type RoleConfig } from "@/lib/ai-interview/harness";
import { JOB_TYPES, LEVELS, LIMITS, WORKPLACES } from "@/lib/job-fields";
import { DIFFICULTY, INTERVIEW, MCQ, type Kind, type Mcq } from "@/lib/screening/fields";
import type { Job } from "@/lib/jobs";
// Static on purpose: a next/dynamic loading shell can't match this editor's first paint
// (level, lock, design and rubric all change its height), and with no shell the route loading.tsx replaces the form.
import { AiConfigEditor } from "./ai-interview/config";
import { field, Field, FormSection } from "./form-field";
import { leaveIfClean, Select, Tabs, toast, useUnsavedGuard } from "./kit";
import { Prose } from "./job-present";
import { backBtn, btnGhost, btnLg, btnOutline, btnPrimary, Icon, icons } from "./ui";

const select = `${field} bg-surface`;
const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong");

/**
 * Dedicated Post a job page in the feed column: grouped sections, then straight to the new listing.
 * `companies`: pages the member verified they work at; only those can be posted for. `initialCompany` preselects one.
 */
export function PostJobForm({
  companies,
  initialCompany,
  job,
}: {
  companies: { id: string; name: string }[];
  initialCompany?: string;
  job?: Job & { questions: string[] | Mcq[]; aiConfig?: RoleConfig | null; started?: boolean };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [workplace, setWorkplace] = useState<string>(job?.workplace ?? "onsite");
  const [screening, setScreening] = useState<Kind | "none">(job?.interview?.kind ?? "none");
  const back = job ? `/dashboard/jobs?tab=posted&id=${job.id}` : "/dashboard/jobs";
  const [now] = useState(Date.now);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);

  /** In-app exits (Back, Cancel) ask before dropping a half-written job. */
  function leave(e: React.MouseEvent) {
    if (!dirty) return;
    e.preventDefault();
    leaveIfClean(true).then((ok) => ok && router.push(back));
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const input = Object.fromEntries(new FormData(e.currentTarget));
      // datetime-local is the poster's local time; the server gets an instant
      if (input.deadlineLocal) input.deadline = String(new Date(String(input.deadlineLocal)).getTime());
      const r = job ? await actions.updateJob(job.id, input) : await actions.postJob(input);
      if ("error" in r) throw new Error(r.error);
      setDirty(false);
      toast(job ? "Job updated" : "Job posted");
      router.push(`/dashboard/jobs?tab=posted&id=${r.job.id}`);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  const options = (opts: Record<string, string>) => Object.entries(opts).map(([value, label]) => ({ value, label }));

  return (
    <>
      <header className="sticky top-14 z-10 flex h-14 items-center gap-4 border-b border-border bg-background/80 px-4 backdrop-blur sm:top-0">
        <Link href={back} onClick={leave} aria-label="Back to jobs" className={backBtn}>
          <Icon d={icons.back} size={18} />
        </Link>
        <h1 className="text-sm font-medium">{job ? "Edit job" : "Post a job"}</h1>
      </header>

      <form onSubmit={submit} onChange={() => setDirty(true)}>
        <FormSection title="Role" hint="What candidates see first in search.">
          <Field label="Job title">
            <input
              name="title"
              required
              autoFocus
              maxLength={LIMITS.title}
              defaultValue={job?.title}
              placeholder="Senior Frontend Engineer"
              className={field}
            />
          </Field>
          <Field label="Company" hint={job ? "can't be changed" : "pages where you verified your work email"}>
            {job ? (
              <input value={job.company} disabled className={`${field} text-muted`} />
            ) : (
              <Select
                name="companyId"
                required
                defaultValue={companies.some((c) => c.id === initialCompany) ? initialCompany : undefined}
                className={select}
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            )}
          </Field>
        </FormSection>

        <FormSection title="Workplace">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Workplace type">
              <Select
                name="workplace"
                value={workplace}
                onChange={setWorkplace}
                className={select}
                options={options(WORKPLACES)}
              />
            </Field>
            <Field label="Location" hint={workplace === "remote" ? "optional" : undefined}>
              <input
                name="location"
                required={workplace !== "remote"}
                maxLength={LIMITS.location}
                defaultValue={job?.location}
                placeholder="City, country"
                className={field}
              />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Job type">
              <Select
                name="type"
                defaultValue={job?.type ?? "full-time"}
                className={select}
                options={options(JOB_TYPES)}
              />
            </Field>
            <Field label="Experience level">
              <Select
                name="level"
                defaultValue={job?.level ?? "mid-senior"}
                className={select}
                options={options(LEVELS)}
              />
            </Field>
          </div>
          <Field label="Salary" hint="optional">
            <input
              name="salary"
              maxLength={LIMITS.salary}
              defaultValue={job?.salary ?? undefined}
              placeholder="$120k–$150k / year"
              className={field}
            />
          </Field>
        </FormSection>

        <DescriptionField initial={job?.description ?? ""} />

        {/* Editing can change the questions and deadline, but not add, remove or switch the screening: earlier applicants got that invite */}
        {(!job || job.interview) && (
          <FormSection
            title="Screening"
            hint="Optional. Applicants get a link and their own candidate ID and password by email and take it online before the deadline. Pick one."
          >
            <div role="radiogroup" aria-label="Screening" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["none", "None", "Applications only"],
                  ["voice", "AI voice interview", `${INTERVIEW.seconds / 60}-min spoken Q&A, AI graded`],
                  ["mcq", "MCQ test", "Timed, auto-graded"],
                  ["ai", "AI interview", "Live technical interview: resume, coding, system design"],
                ] as const
              ).map(([id, label, sub]) => (
                <label
                  key={id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 ${screening === id ? "border-foreground bg-surface" : "border-border hover:bg-surface-hover"}`}
                >
                  <input
                    type="radio"
                    name="screening"
                    value={id}
                    checked={screening === id}
                    disabled={!!job && screening !== id}
                    onChange={() => setScreening(id)}
                    className="mt-0.5 size-4 shrink-0 accent-foreground"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{label}</span>
                    <span className="block text-xs text-muted">
                      {job && screening === id ? "Can't be changed" : sub}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {screening === "mcq" && <McqEditor initial={job?.interview ? (job.questions as Mcq[]) : []} />}
            {screening === "ai" && (
              <AiConfigEditor
                initial={job?.aiConfig ?? null}
                defaultLevel={job ? levelForJob(job.level) : undefined}
                locked={!!job?.started}
              />
            )}
            {screening === "voice" && (
              <>
                <Field label="Questions" hint={`one per line, up to ${INTERVIEW.maxQuestions}`}>
                  <textarea
                    name="questions"
                    required
                    rows={5}
                    defaultValue={job?.interview ? (job.questions as string[]).join("\n") : undefined}
                    maxLength={INTERVIEW.maxQuestions * (INTERVIEW.questionChars + 1)}
                    placeholder={
                      "Walk me through a project you're proud of.\nHow do you debug a slow page?\nWhy are you interested in this role?"
                    }
                    className={`${field} h-auto resize-y py-2 leading-relaxed`}
                  />
                </Field>
              </>
            )}
            {screening !== "none" && (
              <Field label="Deadline" hint="the job closes after this">
                <input
                  name="deadlineLocal"
                  type="datetime-local"
                  required
                  defaultValue={job?.interview ? localInput(job.interview.deadline) : undefined}
                  min={job ? undefined : localInput(now + 3_600_000)}
                  max={localInput(now + 90 * 86_400_000)}
                  className={`${field} sm:w-64`}
                />
              </Field>
            )}
          </FormSection>
        )}

        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/80 px-4 py-3 backdrop-blur sm:bottom-0">
          {error && (
            <p role="alert" className="w-full text-sm text-danger sm:mr-auto sm:w-auto">
              {error}
            </p>
          )}
          <Link href={back} onClick={leave} className={`${btnGhost} ${btnLg}`}>
            Cancel
          </Link>
          <button aria-busy={busy} type="submit" className={`${btnPrimary} ${btnLg}`} disabled={busy}>
            {job ? "Save changes" : "Post job"}
          </button>
        </div>
      </form>
    </>
  );
}

const DESCRIPTION_TEMPLATE = `About the role
What the team does and why this role matters.

Responsibilities:
- Build and ship …
- Work with …

Requirements:
- 3+ years of …
- Experience with …

Benefits:
- …`;

/** "YYYY-MM-DDTHH:mm" in local time, for datetime-local min/max. */
const localInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Description text, counter and preview. Typing stays here so the rest of the form (including the editors) does not re-render; the textarea stays in the form, so its onChange still marks the form dirty. */
function DescriptionField({ initial }: { initial: string }) {
  const [desc, setDesc] = useState(initial);
  const [preview, setPreview] = useState(false);
  return (
    <FormSection
      title="Description"
      hint="Responsibilities, requirements, skills and benefits. Short lines ending in “:” become headings; lines starting with “-” or “1.” become lists."
    >
      <Tabs
        label="Description view"
        tabs={[
          { id: "write", label: "Write" },
          { id: "preview", label: "Preview" },
        ]}
        value={preview ? "preview" : "write"}
        onChange={(v) => setPreview(v === "preview")}
      />
      {/* Stays mounted while previewing so the form still submits it */}
      <textarea
        name="description"
        required
        minLength={50}
        maxLength={LIMITS.description}
        rows={14}
        defaultValue={initial}
        aria-label="Description"
        placeholder={DESCRIPTION_TEMPLATE}
        onChange={(e) => setDesc(e.target.value)}
        onInvalid={() => setPreview(false)}
        className={`${field} h-auto resize-y py-2 leading-relaxed ${preview ? "hidden" : ""}`}
      />
      {preview && (
        <div className="min-h-40 space-y-3 break-words rounded-md border border-border p-4 text-sm leading-relaxed text-foreground/90">
          {desc.trim() ? <Prose text={desc} /> : <p className="text-muted">Nothing to preview yet.</p>}
        </div>
      )}
      <p className="text-right text-xs tabular-nums text-muted">
        {desc.length < 50 ? `${50 - desc.length} more characters needed` : `${desc.length} / ${LIMITS.description}`}
      </p>
    </FormSection>
  );
}

type Draft = { id: string; q: string; options: string[]; answer: number };
const LETTERS = "ABCDEF";
const small =
  "inline-flex h-10 min-w-[2.5rem] items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:h-8 sm:min-w-0";

/** One question. Memo'd so a keystroke in another question does not re-render this row. */
const QuestionRow = memo(function QuestionRow({
  d,
  n,
  removable,
  set,
  onRemove,
}: {
  d: Draft;
  n: number;
  removable: boolean;
  set: (id: string, patch: Partial<Draft>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <li className="space-y-3 rounded-lg border border-border p-3 sm:p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">Question {n + 1}</span>
        {removable && (
          <button
            type="button"
            aria-label={`Remove question ${n + 1}`}
            className={small}
            onClick={() => onRemove(d.id)}
          >
            <Icon d={icons.trash} size={14} />
          </button>
        )}
      </div>
      <textarea
        value={d.q}
        onChange={(e) => set(d.id, { q: e.target.value })}
        required
        rows={2}
        maxLength={MCQ.questionChars}
        aria-label={`Question ${n + 1}`}
        placeholder="Which hook runs after every render by default?"
        className={`${field} h-auto resize-y py-2 leading-relaxed`}
      />
      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs text-muted">Options · select the correct one</legend>
        {d.options.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            {/* form="" keeps these out of the job form's data; the hidden mcq field carries everything */}
            <input
              type="radio"
              form=""
              name={`correct-${d.id}`}
              required
              checked={d.answer === i}
              onChange={() => set(d.id, { answer: i })}
              aria-label={`Option ${LETTERS[i]} is correct`}
              className="size-4 shrink-0 accent-foreground"
            />
            <input
              value={o}
              onChange={(e) => set(d.id, { options: d.options.map((x, k) => (k === i ? e.target.value : x)) })}
              required
              maxLength={MCQ.optionChars}
              aria-label={`Option ${LETTERS[i]}`}
              placeholder={`Option ${LETTERS[i]}`}
              className={`${field} min-w-0 ${d.answer === i ? "border-success" : ""}`}
            />
            {d.options.length > MCQ.minOptions && (
              <button
                type="button"
                aria-label={`Remove option ${LETTERS[i]}`}
                className={small}
                onClick={() =>
                  set(d.id, {
                    options: d.options.filter((_, k) => k !== i),
                    answer: d.answer === i ? -1 : d.answer > i ? d.answer - 1 : d.answer,
                  })
                }
              >
                <Icon d={icons.close} size={14} />
              </button>
            )}
          </div>
        ))}
      </fieldset>
      {d.options.length < MCQ.maxOptions && (
        <button type="button" className={small} onClick={() => set(d.id, { options: [...d.options, ""] })}>
          <Icon d={icons.plus} size={14} />
          Add option
        </button>
      )}
    </li>
  );
});
const blank = (): Draft => ({ id: crypto.randomUUID(), q: "", options: ["", "", "", ""], answer: -1 });
const COUNTS = [5, 10, 15, 20];

/**
 * MCQ builder for the post form: write questions by hand, or have AI draft them from a topic, difficulty and optional
 * context, then edit. Up to MCQ.maxQuestions either way. Posts as JSON in the hidden `mcq` field; the server re-validates.
 */
function McqEditor({ initial }: { initial: Mcq[] }) {
  const [list, setList] = useState<Draft[]>(() =>
    initial.length ? initial.map((q) => ({ ...q, id: crypto.randomUUID() })) : [blank()],
  );
  const [ai, setAi] = useState(!initial.length);
  const [gen, setGen] = useState({ topic: "", difficulty: "medium", count: "10", summary: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const room = MCQ.maxQuestions - list.filter((d) => d.q.trim()).length;
  // Stable so a memo'd row re-renders only when its own draft changes.
  const set = useCallback((id: string, patch: Partial<Draft>) => {
    setList((l) => l.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);
  const onRemove = useCallback((id: string) => {
    setList((l) => l.filter((x) => x.id !== id));
  }, []);

  async function generate() {
    if (!gen.topic.trim()) return setError("Add a topic first.");
    setBusy(true);
    setError("");
    const r = await actions
      .generateQuestions({ ...gen, count: Math.min(Number(gen.count), room) })
      .catch(() => ({ error: "Couldn't reach the server. Try again." }));
    setBusy(false);
    if ("error" in r) return setError(r.error);
    // New questions go after the filled ones; an untouched blank card is replaced
    setList((l) =>
      [...l.filter((d) => d.q.trim()), ...r.questions.map((q) => ({ ...q, id: crypto.randomUUID() }))].slice(
        0,
        MCQ.maxQuestions,
      ),
    );
    toast(`Added ${r.questions.length} question${r.questions.length === 1 ? "" : "s"}. Review them before posting.`);
  }

  return (
    <div className="space-y-4">
      <input
        type="hidden"
        name="mcq"
        value={JSON.stringify(list.map(({ q, options, answer }) => ({ q, options, answer })))}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium tabular-nums">{list.length}</span>
          <span className="text-muted">
            {" "}
            / {MCQ.maxQuestions} questions · {MCQ.secondsPerQuestion / 60} min each
          </span>
        </p>
        <button type="button" className={`${btnOutline} h-10 sm:h-8`} aria-expanded={ai} onClick={() => setAi(!ai)}>
          <Icon d={icons.verified} size={14} />
          Generate with AI
        </button>
      </div>

      {ai && (
        <div className="space-y-4 rounded-lg border border-border bg-surface p-4">
          <Field label="Topic">
            <input
              value={gen.topic}
              onChange={(e) => setGen({ ...gen, topic: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void generate())}
              maxLength={MCQ.topicChars}
              placeholder="React hooks, SQL joins, Excel for finance…"
              className={field}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Difficulty">
              <Select
                value={gen.difficulty}
                onChange={(difficulty) => setGen({ ...gen, difficulty })}
                className={select}
                options={Object.entries(DIFFICULTY).map(([value, label]) => ({ value, label }))}
              />
            </Field>
            <Field label="Questions">
              <Select
                value={gen.count}
                onChange={(count) => setGen({ ...gen, count })}
                className={select}
                options={COUNTS.map((n) => ({ value: String(n), label: String(n) }))}
              />
            </Field>
          </div>
          <Field label="Summary" hint="optional">
            <textarea
              value={gen.summary}
              onChange={(e) => setGen({ ...gen, summary: e.target.value })}
              rows={2}
              maxLength={MCQ.summaryChars}
              placeholder="What the role needs, e.g. “Mid-level frontend role, focus on performance and accessibility.”"
              className={`${field} h-auto resize-y py-2 leading-relaxed`}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {busy && (
              <span className="text-xs text-muted" aria-live="polite">
                Writing questions, this can take half a minute…
              </span>
            )}
            <button
              aria-busy={busy}
              type="button"
              className={btnPrimary}
              disabled={busy || room <= 0}
              onClick={generate}
            >
              {room <= 0 ? `${MCQ.maxQuestions} question limit reached` : "Generate"}
            </button>
          </div>
        </div>
      )}

      <ol className="space-y-3">
        {list.map((d, n) => (
          <QuestionRow key={d.id} d={d} n={n} removable={list.length > 1} set={set} onRemove={onRemove} />
        ))}
      </ol>
      <button
        type="button"
        className={`${btnOutline} h-10 sm:h-8`}
        disabled={list.length >= MCQ.maxQuestions}
        onClick={() => setList((l) => [...l, blank()])}
      >
        <Icon d={icons.plus} size={14} />
        {list.length >= MCQ.maxQuestions ? `${MCQ.maxQuestions} question limit reached` : "Add question"}
      </button>
    </div>
  );
}
