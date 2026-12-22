import Link from "@/components/link";
import { JOB_TYPES, LEVELS, WORKPLACES } from "@/lib/job-fields";
import type { Job, PublicJob } from "@/lib/jobs";
import { parseInline, parseProse } from "@/lib/prose";
import { screeningFacts } from "@/lib/screening/fields";
import { Clamp } from "./kit";
import { btnOutline, CompanyLogo, Icon, icons } from "./ui";

const dateTime = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

type Facts = Pick<PublicJob, "location" | "workplace" | "type" | "level" | "salary" | "interview">;

/** Everything the poster picked on the form, labeled (LinkedIn's job insights / Indeed's "Job details"). */
export function JobFacts({ job: j, h: H = "h3" }: { job: Facts; h?: "h2" | "h3" }) {
  const facts = [
    { icon: icons.pay, label: "Pay", value: j.salary ?? "Not disclosed", muted: !j.salary },
    { icon: icons.jobs, label: "Job type", value: JOB_TYPES[j.type] },
    { icon: icons.level, label: "Experience level", value: LEVELS[j.level] },
    { icon: icons.laptop, label: "Workplace", value: WORKPLACES[j.workplace] },
    {
      icon: icons.pin,
      label: "Location",
      value: j.location || (j.workplace === "remote" ? "Anywhere" : "Not specified"),
    },
    j.interview && {
      icon: j.interview.kind === "mcq" ? icons.file : icons.mic,
      label: "Hiring process",
      value:
        j.interview.kind === "ai"
          ? `AI interview · ${j.interview.flexible ? "up to " : ""}${j.interview.minutes} min: resume, coding and system design`
          : `${j.interview.kind === "mcq" ? "MCQ test" : "AI voice interview"} · ${screeningFacts(j.interview.kind, j.interview.questions)}`,
      sub:
        j.interview.kind === "ai"
          ? `Applicants take it online before ${dateTime(j.interview.deadline)}, with camera and screen sharing. The link and a personal candidate ID and password are emailed on applying.`
          : `Applicants take it online before ${dateTime(j.interview.deadline)}. The link and a personal candidate ID and password are emailed on applying.`,
    },
  ].filter((f) => !!f);
  return (
    <section className="border-b border-border p-4">
      <H className="mb-3 text-sm font-medium">Job details</H>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {facts.map((f) => (
          <div key={f.label} className={`flex gap-3 ${"sub" in f ? "sm:col-span-2" : ""}`}>
            <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border text-muted">
              <Icon d={f.icon} size={16} />
            </span>
            <div className="min-w-0">
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className={`text-sm break-words ${"muted" in f && f.muted ? "text-muted" : "font-medium"}`}>
                {f.value}
              </dd>
              {"sub" in f && (
                <dd className="mt-0.5 text-xs text-muted" suppressHydrationWarning>
                  {f.sub}
                </dd>
              )}
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The company page behind the listing, so candidates know who they'd work for without leaving the job. */
/** `linked`: false on the signed-out share page, where company pages need an account. */
export function AboutCompany({
  name,
  page: p,
  h: H = "h3",
  linked = true,
}: {
  name: string;
  page: NonNullable<Job["page"]>;
  h?: "h2" | "h3";
  linked?: boolean;
}) {
  const meta = [p.industry, p.size && `${p.size} employees`, p.hq].filter(Boolean).join(" · ");
  return (
    <section className="space-y-3 p-4">
      <H className="text-sm font-medium">About the company</H>
      <div className="flex items-center gap-3">
        <CompanyLogo name={name} src={p.logoUrl} size={48} />
        <div className="min-w-0">
          {linked ? (
            <Link
              href={`/company/${p.slug}`}
              className="block truncate text-sm font-medium hover:underline underline-offset-2"
            >
              {name}
            </Link>
          ) : (
            <p className="truncate text-sm font-medium">{name}</p>
          )}
          {p.tagline && <p className="truncate text-xs text-muted">{p.tagline}</p>}
          <p className="text-xs tabular-nums text-muted">
            {p.followers.toLocaleString()} follower{p.followers === 1 ? "" : "s"}
          </p>
        </div>
      </div>
      {meta && <p className="text-sm text-muted">{meta}</p>}
      {p.about && (
        <Clamp lines={4} className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
          {p.about}
        </Clamp>
      )}
      {linked && (
        <Link href={`/company/${p.slug}`} className={`${btnOutline} h-10 sm:h-8`}>
          View company page
        </Link>
      )}
    </section>
  );
}

/** A recruiter's plain-text description with its headings, bullet and numbered lists, bold, links and emails. */
export function Prose({ text, h: H = "h4" }: { text: string; h?: "h3" | "h4" }) {
  return parseProse(text).map((b, i) =>
    b.t === "h" ? (
      <H key={i} className="pt-2 text-sm font-medium text-foreground">
        {b.text}
      </H>
    ) : b.t === "p" ? (
      <p key={i} className="whitespace-pre-wrap">
        <Inline text={b.text} />
      </p>
    ) : (
      <b.t key={i} className={`space-y-1.5 pl-5 ${b.t === "ul" ? "list-disc" : "list-decimal"} marker:text-muted`}>
        {b.items.map((x, j) => (
          <li key={j} className="pl-1">
            <Inline text={x} />
          </li>
        ))}
      </b.t>
    ),
  );
}

function Inline({ text }: { text: string }) {
  return parseInline(text).map((s, i) =>
    s.t === "b" ? (
      <strong key={i} className="font-medium text-foreground">
        {s.text}
      </strong>
    ) : s.t === "url" ? (
      <a
        key={i}
        href={s.text}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="break-all text-link hover:underline underline-offset-2"
      >
        {s.text}
      </a>
    ) : s.t === "email" ? (
      <a key={i} href={`mailto:${s.text}`} className="text-link hover:underline underline-offset-2">
        {s.text}
      </a>
    ) : (
      s.text
    ),
  );
}
