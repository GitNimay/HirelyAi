import { FitBox } from "./fit";
import { lede, panel, strong, wrap } from "./ui";

/* What Hirely is, in one paragraph, over a tilted recruiter shortlist (the Rex "angled band"). The band is art:
   drawn at 1400px wide, scaled per breakpoint, faded into the panel with a mask. */

type Row = { initials: string; tint: string; name: string; role: string; status: string; tone?: string; time: string };

const GROUPS: { label: string; dot: string; rows: Row[] }[] = [
  {
    label: "Under review",
    dot: "bg-[#e0a030] light:bg-[#c27c0e]",
    rows: [
      {
        initials: "AM",
        tint: "bg-sky-500/20",
        name: "Aarav Mehta",
        role: "Senior Backend Engineer",
        status: "In progress",
        time: "now",
      },
      {
        initials: "SL",
        tint: "bg-violet-500/20",
        name: "Sofia Lindqvist",
        role: "Product Designer",
        status: "In progress",
        time: "now",
      },
      {
        initials: "KM",
        tint: "bg-amber-500/20",
        name: "Kwame Mensah",
        role: "Data Analyst",
        status: "Invited, not started",
        time: "4m",
      },
    ],
  },
  {
    label: "Shortlisted",
    dot: "bg-link",
    rows: [
      {
        initials: "MI",
        tint: "bg-emerald-500/20",
        name: "Meera Iyer",
        role: "Senior Backend Engineer",
        status: "86/100 · Strong fit",
        tone: "text-success",
        time: "1h",
      },
      {
        initials: "DO",
        tint: "bg-rose-500/20",
        name: "Daniel Okafor",
        role: "Senior Backend Engineer",
        status: "81/100 · Strong fit",
        tone: "text-success",
        time: "1h",
      },
    ],
  },
  {
    label: "Not selected",
    dot: "bg-danger",
    rows: [
      {
        initials: "TB",
        tint: "bg-zinc-500/20",
        name: "Tomas Berg",
        role: "Data Analyst",
        status: "38/100 · Not a fit",
        tone: "text-danger",
        time: "3h",
      },
    ],
  },
];

export function Statement() {
  return (
    <section aria-label="What Hirely AI is" className={panel}>
      <div className={`${wrap} pt-[clamp(40px,5vw,80px)]`}>
        <p className={`${lede} max-w-[720px]`}>
          <b className={strong}>Hirely AI is a hiring network where an AI runs the first interview.</b> It scores every
          answer against the job and gives recruiters a ranked shortlist, with the reasons. Free for candidates and
          recruiters.
        </p>
      </div>

      <p className="sr-only">
        Illustration: a recruiter&apos;s shortlist, with candidates grouped as under review, shortlisted and not
        selected, each showing their interview status or fit score.
      </p>
      {/* Phones get the desktop picture (the 1424x560 band at xl) scaled down whole, rather than a narrow slice of it */}
      <FitBox
        width={1424}
        className="relative -mt-[clamp(0px,4vw,60px)] aspect-[1424/560] mask-x-from-75% mask-t-from-80% mask-b-from-50% select-none md:aspect-auto md:h-[clamp(220px,40vw,560px)]"
      >
        <div className="absolute top-0 left-0 h-[560px] w-[1424px] origin-top-left [transform:scale(var(--fit,calc(100cqw/1424px)))] md:inset-0 md:size-auto md:[transform:none]">
          <div className="absolute top-1/2 left-1/2 w-[1400px] -translate-x-[44%] -translate-y-[40%] perspective-[1800px] md:scale-[0.72] lg:scale-[0.9] xl:scale-100 2xl:scale-[1.12]">
            <div className="rounded-[48px] border border-border bg-background p-12 [transform:rotateX(50deg)_rotateZ(-25deg)]">
              {GROUPS.map((g) => (
                <div key={g.label} className="mt-10 first:mt-0">
                  <p className="flex items-center gap-4 px-8 pb-3 text-[30px] tracking-[-0.01em] text-muted">
                    <span className={`size-4 rounded-full ${g.dot}`} />
                    {g.label}
                  </p>
                  {g.rows.map((r, i) => (
                    <div
                      key={r.name}
                      className={`flex items-center gap-8 rounded-[32px] px-8 py-6 ${g.label === "Under review" && i === 0 ? "bg-surface" : ""}`}
                    >
                      <span
                        className={`grid size-[76px] shrink-0 place-items-center rounded-full text-[26px] font-medium text-foreground ${r.tint}`}
                      >
                        {r.initials}
                      </span>
                      <span className="w-[440px] shrink-0">
                        <span className="block text-[40px] leading-tight font-medium tracking-[-0.02em] text-foreground">
                          {r.name}
                        </span>
                        <span className="block text-[26px] text-muted">{r.role}</span>
                      </span>
                      <span className={`flex-1 text-[32px] tracking-[-0.01em] ${r.tone ?? "text-foreground"}`}>
                        {r.status}
                      </span>
                      <span className="text-[28px] text-muted">{r.time}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </FitBox>
    </section>
  );
}
