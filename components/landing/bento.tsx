import { BadgeCheck, Briefcase, Building2, FileDown, FileText, Search, Settings, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Fit } from "./fit";
import { lede, panel, strong, wrap } from "./ui";

/* 2x2 bento after Rex: each cell is its own panel, a product window (or the 3D app icon) on top, two-tone copy below.
   Windows are dense, small-type copies of real screens, like Rex's terminal shots. Cells are row-span-2 subgrids so
   the copy lines up across a row whatever the art's height. */

// App window: one step darker than the panel in dark, white with a soft lift in light
const win =
  "overflow-hidden rounded-[10px] border border-white/[0.08] bg-[#141414] text-[11px] leading-[1.45] shadow-[0_1px_2px_rgb(0_0_0/0.3),0_24px_48px_-16px_rgb(0_0_0/0.7)] light:border-black/[0.08] light:bg-white light:shadow-[0_1px_2px_rgb(28_28_25/0.06),0_24px_48px_-18px_rgb(28_28_25/0.22)]";
const hair = "border-foreground/[0.08]";
const pane = `rounded-md border ${hair}`;
const chip = "rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[10px] text-foreground";
const fitTone = (fit: string) => (fit === "Strong fit" ? "text-success" : "text-foreground");

function Win({ title, className = "", children }: { title: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={`${win} ${className}`}>
      <div className={`flex h-8 items-center gap-3 border-b ${hair} px-3`}>
        <span className="flex gap-1.5">
          {["bg-[#ff5f57]", "bg-[#febc2e]", "bg-[#28c840]"].map((c) => (
            <span key={c} className={`size-2.5 rounded-full ${c}`} />
          ))}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-muted">{title}</span>
      </div>
      {children}
    </div>
  );
}

function Avatar({ i, c, size = "size-6 text-[9px]" }: { i: string; c: string; size?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-medium text-white ${c} ${size}`}>{i}</span>
  );
}

const Group = ({ label, dot }: { label: string; dot?: string }) => (
  <p className="mt-3 mb-1 flex items-center gap-1.5 px-2 text-muted first:mt-0">
    {label}
    {dot && <span className={`size-1.5 rounded-full ${dot}`} />}
  </p>
);

function Row({
  i,
  c,
  name,
  sub,
  meta,
  on,
  children,
}: {
  i: string;
  c: string;
  name: string;
  sub: string;
  meta: string;
  on?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`rounded-lg px-2 py-2 ${on ? `border ${hair} bg-foreground/[0.04]` : ""}`}>
      <div className="flex items-start gap-2">
        <Avatar i={i} c={c} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] text-foreground">{name}</span>
          <span className="flex justify-between gap-2 text-muted">
            <span className="truncate">{sub}</span>
            <span className="shrink-0">{meta}</span>
          </span>
        </span>
      </div>
      {children && <div className="mt-1.5 ml-8">{children}</div>}
    </div>
  );
}

/* jobs.tsx pipeline (left) + applicant-review.tsx (right). Wider than the cell and faded out on the right, like
   Rex's sessions window. From lg it bleeds off the cell's edge; below, the same picture (a 750px window cut at 640)
   is scaled down to fit, so phones see what the desktop shows. */
function BothSides() {
  return (
    <>
      <Fit width={640} height={374} className="overflow-x-clip lg:hidden">
        <BothSidesWin className="w-[750px]" />
      </Fit>
      <BothSidesWin className="hidden w-[clamp(560px,52vw,760px)] shrink-0 lg:block" />
    </>
  );
}

function BothSidesWin({ className }: { className: string }) {
  return (
    <Win
      title="Senior Backend Engineer · 24 applicants"
      className={`${className} [mask-image:linear-gradient(to_right,#000_50%,transparent_88%)]`}
    >
      <div className="grid h-[340px] grid-cols-[minmax(0,42%)_minmax(0,1fr)]">
        <div className={`border-r ${hair} p-2`}>
          <Group label="Needs review" dot="bg-danger" />
          <Row i="PN" c="bg-sky-600" name="Priya Nair" sub="Voice interview" meta="now">
            <div className="rounded-md bg-foreground/[0.05] px-2 py-1.5">
              <span className="block text-link">Interview completed</span>
              <span className="text-muted">Scored 92/100. Strong fit for the role.</span>
            </div>
          </Row>
          <Group label="Interviewing" />
          <Row i="DO" c="bg-amber-600" name="Daniel Okafor" sub="Question 3 of 5" meta="2m" on>
            <span className={chip}>Live round</span>
          </Row>
          <Row i="MI" c="bg-violet-600" name="Meera Iyer" sub="Scheduled" meta="4:30 pm" />
          <Group label="Shortlisted" />
        </div>
        <div className="p-3">
          <div className="flex items-center gap-2">
            <Avatar i="PN" c="bg-sky-600" size="size-8 text-[11px]" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] text-foreground">Priya Nair</span>
              <span className="block truncate text-muted">Backend Engineer · 7 years · Pune</span>
            </span>
          </div>
          <p className="mt-3 flex items-baseline gap-2">
            <span className="text-[22px] leading-none font-medium tabular-nums">92</span>
            <span className="text-muted">/100</span>
            <span className={`${fitTone("Strong fit")} ml-1`}>Strong fit</span>
          </p>
          <p className="mt-3 text-muted">Summary</p>
          <p className="text-foreground/85">
            Led the move from a monolith to event-driven services. Clear on trade-offs, explained the retry design
            without prompting.
          </p>
          <p className="mt-3 text-muted">Strengths</p>
          <ul className="text-foreground/85">
            <li>· Distributed systems at scale</li>
            <li>· Postgres tuning and migrations</li>
          </ul>
          <p className="mt-3 text-muted">Concerns</p>
          <ul className="text-foreground/85">
            <li>· Little frontend exposure</li>
          </ul>
        </div>
      </div>
    </Win>
  );
}

const resumeLines = [
  ["w-2/5", "bg-foreground/40"],
  ["w-1/4", ""],
  ["mt-2 w-full", ""],
  ["w-11/12", ""],
  ["w-4/5", ""],
  ["mt-2 w-1/3", "bg-foreground/30"],
  ["w-full", ""],
  ["w-5/6", ""],
  ["w-3/4", ""],
  ["mt-2 w-1/3", "bg-foreground/30"],
  ["w-full", ""],
  ["w-2/3", ""],
] as const;

/* Resume upload: the PDF on the left, the profile it filled on the right, export at the bottom. Drawn at 560px
   and scaled down in narrower cells (354 = 32 title bar + 320 + borders) */
function Resume() {
  return (
    <Fit width={560} height={354}>
      <Win
        title={
          <>
            <FileText strokeWidth={1.5} aria-hidden className="size-3.5" /> aarav-mehta-resume.pdf
          </>
        }
        className="w-[560px]"
      >
        <div className="grid h-[320px] grid-cols-2 gap-2 p-2">
          <div className={`${pane} flex flex-col p-3`}>
            <p className="mb-2 text-muted">resume.pdf</p>
            <div className="flex flex-1 flex-col gap-1.5 rounded-sm bg-foreground/[0.04] p-3">
              {resumeLines.map(([w, c], k) => (
                <span key={k} className={`h-1 rounded-full ${c || "bg-foreground/15"} ${w}`} />
              ))}
            </div>
          </div>
          <div className="grid grid-rows-[1fr_auto] gap-2">
            <div className={`${pane} p-3`}>
              <p className="mb-2 flex justify-between text-muted">
                Profile <span className="text-success">14 fields filled</span>
              </p>
              <div className="flex items-center gap-2">
                <Avatar i="AM" c="bg-emerald-600" size="size-7 text-[10px]" />
                <span className="min-w-0">
                  <span className="block truncate text-[12px] text-foreground">Aarav Mehta</span>
                  <span className="block truncate text-muted">Product Designer · 6 years</span>
                </span>
              </div>
              <div className={`mt-2.5 border-t border-dashed ${hair} pt-2`}>
                <p className="truncate text-foreground">Senior Product Designer</p>
                <p className="truncate text-muted">Razorpay, 2022 to now</p>
                <p className="mt-1.5 truncate text-foreground">Product Designer</p>
                <p className="truncate text-muted">Swiggy, 2019 to 2022</p>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1">
                <span className={chip}>Figma</span>
                <span className={chip}>Design systems</span>
                <span className={chip}>Prototyping</span>
              </div>
            </div>
            <div className={`${pane} flex items-center justify-between gap-2 px-3 py-2`}>
              <span className="truncate text-muted">ATS-friendly PDF</span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground px-2 py-1 text-[10px] font-medium text-background">
                <FileDown strokeWidth={1.75} aria-hidden className="size-3" />
                Export PDF
              </span>
            </div>
          </div>
        </div>
      </Win>
    </Fit>
  );
}

const roles = [
  ["Senior Backend Engineer", "Pune, hybrid", "2d", 24],
  ["Product Designer", "Remote, India", "5d", 11],
  ["Data Analyst", "Bengaluru", "1w", 38],
] as const;

/* company.tsx: nav rail, the page with its verified badge, open roles. Drawn at 600px, scaled like Resume */
function Company() {
  const nav = [
    [Building2, "Overview", true],
    [Briefcase, "Jobs", false],
    [Users, "People", false],
    [Settings, "Settings", false],
  ] as const;
  return (
    <Fit width={600} height={354}>
      <Win
        title={
          <>
            <Search strokeWidth={1.5} aria-hidden className="size-3.5" /> hirely.ai/company/northwind-labs
          </>
        }
        className="w-[600px]"
      >
        <div className="grid h-[320px] grid-cols-[110px_minmax(0,1fr)]">
          <nav className={`flex flex-col gap-0.5 border-r ${hair} p-2`}>
            {nav.map(([I, label, on]) => (
              <span
                key={label}
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 ${on ? "bg-foreground/[0.06] text-foreground" : "text-muted"}`}
              >
                <I strokeWidth={1.5} aria-hidden className="size-3.5 shrink-0" />
                {label}
              </span>
            ))}
          </nav>
          <div className="min-w-0">
            <div className="h-14 bg-[#2a3644] light:bg-[#dfe7ef]" />
            <div className="px-3">
              <span className="-mt-5 grid size-10 place-items-center rounded-lg border-2 border-[#141414] bg-[#0f766e] text-[13px] font-medium text-white light:border-white">
                N
              </span>
              <p className="mt-1.5 flex items-center gap-1 text-[13px] text-foreground">
                Northwind Labs
                <BadgeCheck strokeWidth={1.75} aria-hidden className="size-3.5 shrink-0 text-link" />
              </p>
              <p className="text-muted">Verified by work email · northwindlabs.com</p>
            </div>
            <div className={`mx-3 mt-3 ${pane}`}>
              <p className={`border-b ${hair} px-2.5 py-1.5 text-muted`}>3 open roles</p>
              {roles.map(([role, place, age, n]) => (
                <div
                  key={role}
                  className={`flex items-center gap-3 border-b border-dashed ${hair} px-2.5 py-1.5 last:border-0`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">{role}</span>
                    <span className="block truncate text-muted">{place}</span>
                  </span>
                  <span className="shrink-0 text-muted tabular-nums">{n} applied</span>
                  <span className="w-5 shrink-0 text-right text-muted">{age}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Win>
    </Fit>
  );
}

/* The app icon, large, like Rex's ghost cell */
function AppIcon() {
  return (
    <img
      src="/landing/app-icon.webp"
      width={512}
      height={512}
      alt=""
      loading="lazy"
      decoding="async"
      className="size-[clamp(180px,24vw,340px)]"
    />
  );
}

function Cell({ title, body, visual, bleed }: { title: string; body: string; visual: ReactNode; bleed?: boolean }) {
  return (
    <article className={`${panel} row-span-2 grid grid-cols-1 grid-rows-subgrid gap-0`}>
      <div
        aria-hidden
        className={`flex min-h-[clamp(260px,36vw,560px)] items-center justify-center px-[clamp(20px,5vw,72px)] py-[clamp(32px,6vw,96px)] select-none ${bleed ? "lg:justify-start lg:pr-0" : ""}`}
      >
        {visual}
      </div>
      <div className={`${wrap} pb-[clamp(28px,3.5vw,48px)]`}>
        <div className={`${lede} max-w-[36rem]`}>
          <h3 className={`inline ${strong}`}>{title}</h3> {body}
        </div>
      </div>
    </article>
  );
}

export function Bento() {
  return (
    <section aria-labelledby="bento-title" className="grid grid-cols-1 gap-2 lg:grid-cols-2">
      <h2 id="bento-title" className="sr-only">
        What you get
      </h2>
      <Cell
        title="Made for both sides."
        body="Candidates are judged on experience, not keywords. Recruiters get a shortlist, not phone screens."
        visual={<BothSides />}
        bleed
      />
      <Cell title="A professional network." body="Posts, replies, reactions and follows." visual={<AppIcon />} />
      <Cell
        title="Profiles from resumes."
        body="Upload a resume to fill your profile. Export it as an ATS-friendly PDF."
        visual={<Resume />}
      />
      <Cell
        title="Verified company pages."
        body="One domain, verified by work email. Only verified pages can post jobs."
        visual={<Company />}
      />
    </section>
  );
}
