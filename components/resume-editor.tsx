"use client";

import { AnimatePresence } from "motion/react";
import { useRouter } from "next/navigation";
import { memo, useCallback, useState, type Dispatch, type ReactNode, type SetStateAction, useId } from "react";
import { saveMyResume } from "@/app/onboarding/actions";
import type { CompanyCard } from "@/lib/companies";
import {
  emptyEducation,
  emptyExperience,
  emptyProject,
  LIMITS,
  missingFields,
  type Education,
  type Experience,
  type Project,
  type Resume,
} from "@/lib/resume-fields";
import { cn } from "@/lib/utils";
import { CompanyPicker } from "./company-picker";
import { ask, leaveIfClean, Modal, toast, useUnsavedGuard } from "./kit";
import { F, input, StatusPicker } from "./resume-fields-ui";
import { Block, ExperienceItem } from "./resume-view";
import { backBtn, btnGhost, btnPrimary, Icon, icons, ErrorText } from "./ui";

const area = `${input} h-auto resize-y py-2`;
const ring = (bad: boolean) => (bad ? "border-danger" : "border-line-control hover:border-line-control-hover");

/** Chips you add with Enter or a comma, and remove with × or Backspace. */
export function Tags({
  value,
  onChange,
  placeholder,
  bad,
  max,
  suggestions = [],
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  bad?: boolean;
  max: number;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const next = raw
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t && !value.some((v) => v.toLowerCase() === t.toLowerCase()));
    if (next.length) onChange([...value, ...next].slice(0, max));
    setDraft("");
  };
  const unused = suggestions.filter((s) => s && !value.some((v) => v.toLowerCase() === s.toLowerCase()));
  return (
    <div>
      <div
        className={`flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 shadow-(--elev-control) transition-[border-color,box-shadow] duration-150 focus-within:border-ring ${ring(!!bad)}`}
      >
        {value.map((t) => (
          <span key={t} className="inline-flex h-6 items-center gap-1 rounded-md bg-surface-hover pl-2 pr-1 text-xs">
            {t}
            <button
              type="button"
              aria-label={`Remove ${t}`}
              onClick={() => onChange(value.filter((v) => v !== t))}
              className="press rounded p-1 text-muted hover:text-foreground sm:p-0.5"
            >
              <Icon d={icons.close} size={12} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => draft && add(draft)}
          placeholder={value.length ? "" : placeholder}
          disabled={value.length >= max}
          className="h-6 min-w-24 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted sm:text-sm"
        />
      </div>
      {unused.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {unused.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="press inline-flex min-h-10 items-center gap-1 rounded-md border border-dashed border-border px-3 text-xs text-muted hover:border-foreground hover:text-foreground sm:h-6 sm:min-h-0 sm:px-2"
            >
              <Icon d={icons.plus} size={11} />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  hint,
  bad,
  onAdd,
  addLabel,
  children,
}: {
  title: string;
  hint?: string;
  bad?: boolean;
  onAdd?: () => void;
  addLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 border-t border-border pt-6 first:border-0 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">{title}</h3>
          {bad ? (
            <p className="mt-1 text-sm text-danger">Add at least one</p>
          ) : (
            hint && <p className="mt-1 text-sm text-muted">{hint}</p>
          )}
        </div>
        {onAdd && (
          <button type="button" onClick={onAdd} className={`${btnGhost} min-h-10 sm:min-h-0`}>
            <Icon d={icons.plus} size={14} />
            {addLabel}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** A removable card for one list entry. */
function Entry({ label, onRemove, children }: { label: string; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="relative grid gap-3 rounded-xl border border-border bg-surface/50 p-4 pr-10 max-sm:bg-transparent sm:grid-cols-2">
      <button
        type="button"
        aria-label={`Remove ${label}`}
        title="Remove"
        onClick={onRemove}
        className="press absolute right-0 top-0 flex size-10 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-danger sm:right-2 sm:top-2 sm:block sm:size-auto sm:p-1.5"
      >
        <Icon d={icons.trash} size={14} />
      </button>
      {children}
    </div>
  );
}

// Same blanks missingFields outlines, read off this row so a fresh `missing` array doesn't rerender the others.
const experienceBad = (e: Experience, show: boolean) =>
  show
    ? { title: !e.title, company: !e.company, start: !e.start, end: !!(e.end && e.start && e.end < e.start) }
    : { title: false, company: false, start: false, end: false };

const ExperienceRow = memo(function ExperienceRow({
  entry: e,
  index: i,
  show,
  onPatch,
  onRemove,
}: {
  entry: Experience;
  index: number;
  show: boolean;
  onPatch: (i: number, patch: Partial<Experience>) => void;
  onRemove: (i: number) => void;
}) {
  const p = experienceBad(e, show);
  return (
    <Entry label="experience" onRemove={() => onRemove(i)}>
      <F label="Title" bad={p.title}>
        <input
          value={e.title}
          onChange={(ev) => onPatch(i, { title: ev.target.value })}
          maxLength={LIMITS.short}
          placeholder="Software engineer"
          className={`${input} ${ring(p.title)}`}
        />
      </F>
      <F label="Company" bad={p.company}>
        <input
          value={e.company}
          onChange={(ev) => onPatch(i, { company: ev.target.value, companyId: undefined })}
          maxLength={LIMITS.short}
          className={`${input} ${ring(p.company)}`}
        />
      </F>
      <F label="Start" bad={p.start}>
        <input
          type="month"
          value={e.start}
          onChange={(ev) => onPatch(i, { start: ev.target.value })}
          className={`${input} ${ring(p.start)}`}
        />
      </F>
      <F label="End" bad={p.end}>
        <input
          type={e.current ? "text" : "month"}
          value={e.current ? "Present" : e.end}
          disabled={e.current}
          onChange={(ev) => onPatch(i, { end: ev.target.value })}
          className={`${input} ${ring(p.end)}`}
        />
      </F>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          checked={e.current}
          onChange={(ev) => onPatch(i, { current: ev.target.checked, end: "" })}
          className="size-4"
        />
        I currently work here
      </label>
      <F label="Location" hint="optional" className="sm:col-span-2">
        <input
          value={e.location}
          onChange={(ev) => onPatch(i, { location: ev.target.value })}
          maxLength={LIMITS.short}
          className={`${input} ${ring(false)}`}
        />
      </F>
      <F label="What you did" hint="one point per line" className="sm:col-span-2">
        <textarea
          value={e.description}
          onChange={(ev) => onPatch(i, { description: ev.target.value })}
          rows={3}
          maxLength={LIMITS.description}
          className={`${area} ${ring(false)}`}
        />
      </F>
    </Entry>
  );
});

const EducationRow = memo(function EducationRow({
  entry: e,
  index: i,
  show,
  onPatch,
  onRemove,
}: {
  entry: Education;
  index: number;
  show: boolean;
  onPatch: (i: number, patch: Partial<Education>) => void;
  onRemove: (i: number) => void;
}) {
  const school = show && !e.school;
  const degree = show && !e.degree;
  return (
    <Entry label="education" onRemove={() => onRemove(i)}>
      <F label="School or college" bad={school} className="sm:col-span-2">
        <input
          value={e.school}
          onChange={(ev) => onPatch(i, { school: ev.target.value })}
          maxLength={LIMITS.short}
          className={`${input} ${ring(school)}`}
        />
      </F>
      <F label="Degree" bad={degree}>
        <input
          value={e.degree}
          onChange={(ev) => onPatch(i, { degree: ev.target.value })}
          maxLength={LIMITS.short}
          placeholder="B.Tech"
          className={`${input} ${ring(degree)}`}
        />
      </F>
      <F label="Field of study" hint="optional">
        <input
          value={e.field}
          onChange={(ev) => onPatch(i, { field: ev.target.value })}
          maxLength={LIMITS.short}
          placeholder="Computer Science"
          className={`${input} ${ring(false)}`}
        />
      </F>
      <F label="Start" hint="optional">
        <input
          type="month"
          value={e.start}
          onChange={(ev) => onPatch(i, { start: ev.target.value })}
          className={`${input} ${ring(false)}`}
        />
      </F>
      <F label="End" hint="or expected">
        <input
          type="month"
          value={e.end}
          onChange={(ev) => onPatch(i, { end: ev.target.value })}
          className={`${input} ${ring(false)}`}
        />
      </F>
      <F label="Grade" hint="optional">
        <input
          value={e.grade}
          onChange={(ev) => onPatch(i, { grade: ev.target.value })}
          maxLength={30}
          placeholder="8.6 CGPA"
          className={`${input} ${ring(false)}`}
        />
      </F>
    </Entry>
  );
});

const ProjectRow = memo(function ProjectRow({
  entry: pr,
  index: i,
  show,
  onPatch,
  onRemove,
}: {
  entry: Project;
  index: number;
  show: boolean;
  onPatch: (i: number, patch: Partial<Project>) => void;
  onRemove: (i: number) => void;
}) {
  const name = show && !pr.name;
  return (
    <Entry label="project" onRemove={() => onRemove(i)}>
      <F label="Name" bad={name}>
        <input
          value={pr.name}
          onChange={(ev) => onPatch(i, { name: ev.target.value })}
          maxLength={LIMITS.short}
          className={`${input} ${ring(name)}`}
        />
      </F>
      <F label="Link" hint="optional">
        <input
          value={pr.link}
          onChange={(ev) => onPatch(i, { link: ev.target.value })}
          maxLength={LIMITS.link}
          inputMode="url"
          placeholder="github.com/you/project"
          className={`${input} ${ring(false)}`}
        />
      </F>
      <F label="Description" hint="optional" className="sm:col-span-2">
        <textarea
          value={pr.description}
          onChange={(ev) => onPatch(i, { description: ev.target.value })}
          rows={2}
          maxLength={LIMITS.description}
          className={`${area} ${ring(false)}`}
        />
      </F>
    </Entry>
  );
});

/**
 * The whole resume as a form. Controlled: the parent owns `value`.
 * `missing` holds paths from missingFields(); they're outlined once `show` is set (after a save attempt, or right after extraction).
 * `basics: false` hides name/phone/city/status when an earlier step already asked for them.
 */
export function ResumeEditor({
  value: r,
  onChange,
  missing,
  show,
  basics = true,
}: {
  value: Resume;
  onChange: Dispatch<SetStateAction<Resume>>;
  missing: string[];
  show: boolean;
  basics?: boolean;
}) {
  const bad = (path: string) => show && missing.includes(path);
  const set = <K extends keyof Resume>(k: K, v: Resume[K]) => onChange({ ...r, [k]: v });
  // Functional updates: the callback identity stays put, and untouched row objects keep their reference.
  const patchExperience = useCallback(
    (i: number, patch: Partial<Experience>) => {
      onChange((prev) => ({
        ...prev,
        experience: prev.experience.map((e, j) => (j === i ? { ...e, ...patch } : e)),
      }));
    },
    [onChange],
  );
  const removeExperience = useCallback(
    (i: number) => {
      onChange((prev) => ({ ...prev, experience: prev.experience.filter((_, j) => j !== i) }));
    },
    [onChange],
  );
  const patchEducation = useCallback(
    (i: number, patch: Partial<Education>) => {
      onChange((prev) => ({
        ...prev,
        education: prev.education.map((e, j) => (j === i ? { ...e, ...patch } : e)),
      }));
    },
    [onChange],
  );
  const removeEducation = useCallback(
    (i: number) => {
      onChange((prev) => ({ ...prev, education: prev.education.filter((_, j) => j !== i) }));
    },
    [onChange],
  );
  const patchProject = useCallback(
    (i: number, patch: Partial<Project>) => {
      onChange((prev) => ({
        ...prev,
        projects: prev.projects.map((e, j) => (j === i ? { ...e, ...patch } : e)),
      }));
    },
    [onChange],
  );
  const removeProject = useCallback(
    (i: number) => {
      onChange((prev) => ({ ...prev, projects: prev.projects.filter((_, j) => j !== i) }));
    },
    [onChange],
  );
  const text = (k: "name" | "headline" | "email" | "phone" | "city" | "summary") => ({
    value: r[k],
    onChange: (e: { target: { value: string } }) => set(k, e.target.value),
  });

  return (
    <div className="space-y-6">
      {basics && (
        <Section title="Basic details">
          <div className="grid gap-3 sm:grid-cols-2">
            <F label="Full name" bad={bad("name")}>
              <input {...text("name")} maxLength={50} autoComplete="name" className={`${input} ${ring(bad("name"))}`} />
            </F>
            <F label="Headline" hint="optional">
              <input
                {...text("headline")}
                maxLength={LIMITS.headline}
                placeholder="Frontend developer"
                className={`${input} ${ring(false)}`}
              />
            </F>
            <F label="Email" bad={bad("email")}>
              <input
                {...text("email")}
                type="email"
                maxLength={254}
                autoComplete="email"
                className={`${input} ${ring(bad("email"))}`}
              />
            </F>
            <F label="Phone" bad={bad("phone")}>
              <input
                {...text("phone")}
                type="tel"
                maxLength={30}
                autoComplete="tel"
                placeholder="+91 98765 43210"
                className={`${input} ${ring(bad("phone"))}`}
              />
            </F>
            <F label="Current city" bad={bad("city")} className="sm:col-span-2">
              <input
                {...text("city")}
                maxLength={60}
                autoComplete="address-level2"
                placeholder="Pune"
                className={`${input} ${ring(bad("city"))}`}
              />
            </F>
          </div>
          <F label="Current status">
            <StatusPicker value={r.status} onChange={(s) => set("status", s)} />
          </F>
        </Section>
      )}

      <Section title="About" hint="A short summary recruiters read first. Optional.">
        <textarea
          {...text("summary")}
          rows={3}
          maxLength={LIMITS.summary}
          placeholder="Frontend developer with 3 years building React apps…"
          className={`${area} ${ring(false)}`}
        />
      </Section>

      <Section
        title="Experience"
        hint={r.status === "working" ? "Jobs and internships, most recent first" : "Internships and jobs. Optional."}
        bad={bad("experience")}
        onAdd={() =>
          set("experience", [
            ...r.experience,
            { ...emptyExperience(), current: r.status === "working" && !r.experience.length },
          ])
        }
        addLabel="Add"
      >
        {r.experience.map((e, i) => (
          <ExperienceRow
            key={i}
            entry={e}
            index={i}
            show={show}
            onPatch={patchExperience}
            onRemove={removeExperience}
          />
        ))}
      </Section>

      <Section
        title="Education"
        bad={bad("education")}
        onAdd={() => set("education", [...r.education, emptyEducation()])}
        addLabel="Add"
      >
        {r.education.map((e, i) => (
          <EducationRow key={i} entry={e} index={i} show={show} onPatch={patchEducation} onRemove={removeEducation} />
        ))}
      </Section>

      <Section
        title="Projects"
        hint="Optional"
        onAdd={() => set("projects", [...r.projects, emptyProject()])}
        addLabel="Add"
      >
        {r.projects.map((pr, i) => (
          <ProjectRow key={i} entry={pr} index={i} show={show} onPatch={patchProject} onRemove={removeProject} />
        ))}
      </Section>

      <Section title="Skills" hint="Press Enter or comma after each" bad={bad("skills")}>
        <Tags
          value={r.skills}
          onChange={(v) => set("skills", v)}
          placeholder="React, SQL, Figma…"
          bad={bad("skills")}
          max={LIMITS.skills}
        />
      </Section>

      <Section title="Preferred job locations" hint="Where you'd like to work" bad={bad("preferredLocations")}>
        <Tags
          value={r.preferredLocations}
          onChange={(v) => set("preferredLocations", v)}
          placeholder="Bengaluru, Remote…"
          bad={bad("preferredLocations")}
          max={LIMITS.locations}
          suggestions={[r.city, "Remote", "Bengaluru", "Pune", "Mumbai", "Hyderabad", "Delhi NCR"].filter(
            (s, i, a) => a.indexOf(s) === i,
          )}
        />
      </Section>
    </div>
  );
}

/** /settings/resume: the editor with a sticky Save bar. Saving also updates the profile's name, city and headline. */
export function ResumeForm({ initial }: { initial: Resume }) {
  const router = useRouter();
  const [r, setR] = useState(initial);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = missingFields(r);
  const dirty = r !== initial;
  useUnsavedGuard(dirty && !busy);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setShow(true);
    if (missing.length) return setError("Fill in the highlighted fields to save.");
    setBusy(true);
    setError("");
    const res = await saveMyResume(r).catch(() => ({ error: "Couldn't save. Try again." }));
    setBusy(false);
    if ("error" in res) return setError(res.error);
    toast("Resume saved");
    router.back();
    router.refresh();
  }

  return (
    <form onSubmit={save} noValidate className="pb-8">
      <header className="sticky top-14 z-10 flex h-14 items-center gap-4 border-b border-border bg-background px-4 sm:top-0">
        <button
          type="button"
          aria-label="Back"
          onClick={() => leaveIfClean(dirty).then((ok) => ok && router.back())}
          className={backBtn}
        >
          <Icon d={icons.back} size={18} />
        </button>
        <h1 className="flex-1 text-sm font-medium">Edit resume</h1>
        <button aria-busy={busy} type="submit" className={btnPrimary} disabled={busy}>
          Save
        </button>
      </header>
      <div className="space-y-4 px-4 pt-5">
        <ResumeEditor value={r} onChange={setR} missing={missing} show={show} />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </form>
  );
}

/**
 * Experience on your own About tab, edited in place (LinkedIn style). It's the same resume the Resume tab and PDF use,
 * so every save shows up there too. `companies`: pages already linked, for logos.
 */
export function ExperienceManager({ resume, companies }: { resume: Resume; companies: Record<string, CompanyCard> }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ i: number; e: Experience } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(experience: Experience[], done: string) {
    setBusy(true);
    const res = await saveMyResume({ ...resume, experience }).catch(() => ({ error: "Couldn't save. Try again." }));
    setBusy(false);
    if ("error" in res) return res.error;
    toast(done);
    setEditing(null);
    router.refresh();
    return null;
  }

  const edit = (i: number) => (
    <button
      type="button"
      aria-label="Edit experience"
      title="Edit"
      disabled={busy}
      onClick={() => setEditing({ i, e: resume.experience[i] })}
      className="press rounded-md p-2 text-muted hover:bg-surface-hover hover:text-foreground sm:p-1"
    >
      <Icon d={icons.edit} size={14} />
    </button>
  );

  return (
    <Block
      title="Experience"
      empty={!resume.experience.length}
      action={
        <button
          type="button"
          disabled={busy}
          onClick={() => setEditing({ i: -1, e: { ...emptyExperience(), current: !resume.experience.length } })}
          className={`${btnGhost} min-h-10 sm:min-h-0`}
        >
          <Icon d={icons.plus} size={14} />
          Add
        </button>
      }
    >
      {resume.experience.map((e, i) => (
        <ExperienceItem key={i} e={e} page={e.companyId ? companies[e.companyId] : undefined} action={edit(i)} />
      ))}
      <AnimatePresence>
        {editing && (
          <ExperienceDialog
            initial={editing.e}
            logoUrl={editing.e.companyId ? companies[editing.e.companyId]?.logoUrl : null}
            onClose={() => setEditing(null)}
            onSave={(e) =>
              save(
                editing.i < 0 ? [e, ...resume.experience] : resume.experience.map((x, j) => (j === editing.i ? e : x)),
                "Experience saved",
              )
            }
            onDelete={
              editing.i < 0
                ? undefined
                : async () =>
                    (await ask({
                      title: "Delete this experience?",
                      body: "It's removed from your profile and resume.",
                      confirm: "Delete",
                      danger: true,
                    }))
                      ? save(
                          resume.experience.filter((_, j) => j !== editing.i),
                          "Experience deleted",
                        )
                      : null
            }
          />
        )}
      </AnimatePresence>
    </Block>
  );
}

function ExperienceDialog({
  initial,
  logoUrl: initialLogo,
  onClose,
  onSave,
  onDelete,
}: {
  initial: Experience;
  logoUrl?: string | null;
  onClose: () => void;
  onSave: (e: Experience) => Promise<string | null>;
  onDelete?: () => Promise<string | null>;
}) {
  const [e, setE] = useState(initial);
  const [logoUrl, setLogoUrl] = useState(initialLogo);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formId = useId();
  const set = (patch: Partial<Experience>) => setE((x) => ({ ...x, ...patch }));
  const bad = {
    title: !e.title.trim(),
    company: !e.company.trim(),
    start: !e.start,
    end: !!e.end && !!e.start && e.end < e.start,
  };
  const p = (k: keyof typeof bad) => show && bad[k];

  async function run(call: () => Promise<string | null>) {
    setBusy(true);
    setError((await call()) ?? "");
    setBusy(false);
  }

  return (
    <Modal
      title={initial.title ? "Edit experience" : "Add experience"}
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(onDelete)}
              className={cn(btnGhost, "mr-auto text-danger hover:text-danger")}
            >
              <Icon d={icons.trash} size={14} />
              Delete
            </button>
          )}
          <button type="button" className={btnGhost} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button aria-busy={busy} type="submit" form={formId} className={btnPrimary} disabled={busy}>
            Save
          </button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          setShow(true);
          if (!Object.values(bad).some(Boolean)) run(() => onSave(e));
        }}
        className="grid gap-3 px-6 pb-6 pt-3 sm:grid-cols-2"
      >
        <F label="Title" bad={p("title")} className="sm:col-span-2">
          <input
            data-autofocus
            value={e.title}
            onChange={(ev) => set({ title: ev.target.value })}
            maxLength={LIMITS.short}
            placeholder="Software engineer"
            className={`${input} ${ring(p("title"))}`}
          />
        </F>
        <div className="space-y-1.5 sm:col-span-2">
          <span className="flex items-baseline justify-between text-sm font-medium">
            Company
            {p("company") ? (
              <span className="text-xs font-normal text-danger">Required</span>
            ) : (
              <span className="text-xs font-normal text-muted">pick a page to show its logo</span>
            )}
          </span>
          <CompanyPicker
            value={e.company}
            companyId={e.companyId}
            logoUrl={logoUrl}
            invalid={p("company")}
            onChange={(company, companyId, logo) => (set({ company, companyId }), setLogoUrl(logo))}
          />
        </div>
        <F label="Start" bad={p("start")}>
          <input
            type="month"
            value={e.start}
            onChange={(ev) => set({ start: ev.target.value })}
            className={`${input} ${ring(p("start"))}`}
          />
        </F>
        <F label="End" bad={p("end")}>
          <input
            type={e.current ? "text" : "month"}
            value={e.current ? "Present" : e.end}
            disabled={e.current}
            onChange={(ev) => set({ end: ev.target.value })}
            className={`${input} ${ring(p("end"))}`}
          />
        </F>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={e.current}
            onChange={(ev) => set({ current: ev.target.checked, end: "" })}
            className="size-4"
          />
          I currently work here
        </label>
        <F label="Location" hint="optional" className="sm:col-span-2">
          <input
            value={e.location}
            onChange={(ev) => set({ location: ev.target.value })}
            maxLength={LIMITS.short}
            className={`${input} ${ring(false)}`}
          />
        </F>
        <F label="What you did" hint="one point per line" className="sm:col-span-2">
          <textarea
            value={e.description}
            onChange={(ev) => set({ description: ev.target.value })}
            rows={4}
            maxLength={LIMITS.description}
            className={`${area} ${ring(false)}`}
          />
        </F>
        {error && <ErrorText className="sm:col-span-2">{error}</ErrorText>}
      </form>
    </Modal>
  );
}
