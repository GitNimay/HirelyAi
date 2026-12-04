import Link from "next/link";
import { Code2, ListChecks, Mic, PenTool } from "lucide-react";
import { DemoButton } from "@/components/demo-button";
import { HeroScreens } from "@/components/hero-screens";
import { LogoMark } from "@/components/hero-logo";
import { btn, btnGhost, btnOutline, btnPrimary, Icon, icons, navItems } from "@/components/ui";
import { iconProps, panel, pillPrimary, pillSecondary } from "./ui";

const formats = [
  { Icon: Mic, label: "Voice interview" },
  { Icon: ListChecks, label: "Timed test" },
  { Icon: Code2, label: "AI interview: coding round" },
  { Icon: PenTool, label: "AI interview: whiteboard round" },
];

// Painted backdrop behind the phone (public/landing/bg-blue.webp), the same in both themes
const clouds = "bg-[url(/landing/bg-blue.webp)] bg-cover bg-center";

/* Three panels (text, product window, phone). --edge is where `wrap` puts content inside a panel, so the copy lines up
   with the header brand and every section below. Phones: text, then the window; the phone panel joins from md. */
export function Hero({ cta }: { cta: { href: string; label: string } }) {
  return (
    <section className="@container">
      <div className="grid gap-2 [--edge:calc(max((100cqw_-_1320px)/2,0px)_+_clamp(20px,5vw,72px))] md:grid-cols-[minmax(0,1fr)_minmax(0,0.46fr)] lg:h-[clamp(600px,calc(100dvh_-_72px),860px)] lg:grid-cols-[calc(var(--edge)_+_clamp(330px,27vw,470px))_minmax(0,1fr)_minmax(0,0.4fr)]">
        <div
          className={`${panel} flex flex-col justify-end px-[var(--edge)] pt-[clamp(40px,9vw,72px)] pb-[clamp(36px,6vw,56px)] md:col-span-2 lg:col-span-1 lg:pr-[clamp(24px,2.6vw,44px)] lg:pb-[clamp(40px,4.4vw,64px)]`}
        >
          <img
            src="/landing/app-icon.webp"
            width={64}
            height={64}
            alt=""
            className="size-14 shrink-0 rounded-[16px] md:size-16"
          />
          <h1 className="mt-[clamp(28px,3.2vw,48px)] text-(length:--fs-display) leading-[1.06] font-normal tracking-[-0.035em]">
            Meet Hirely.
            <span className="block text-balance text-muted">Hire on signal, not on resumes.</span>
          </h1>
          <div className="mt-[clamp(28px,2.8vw,40px)] flex flex-wrap gap-2.5">
            <Link href={cta.href} className={`${pillPrimary}`}>
              {cta.label}
            </Link>
            <DemoButton className={`${pillSecondary}`} />
          </div>
          <ul aria-label="Interview formats" className="mt-[clamp(28px,2.8vw,40px)] flex gap-5 text-muted">
            {formats.map(({ Icon, label }) => (
              <li key={label} title={label}>
                <Icon {...iconProps} className="size-5" />
                <span className="sr-only">{label}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={`${panel} h-[clamp(300px,78vw,540px)] font-sans md:h-[clamp(440px,52vw,560px)] lg:h-auto`}>
          <HeroScreens />
        </div>

        <div
          className={`${panel} ${clouds} hidden items-center justify-center [container-type:size] md:flex md:h-[clamp(440px,52vw,560px)] lg:h-auto`}
        >
          <Phone />
        </div>
      </div>
    </section>
  );
}

/* The candidate's side on a phone: the real job page after Easy Apply (components/jobs.tsx), inside the real phone
   shell (dashboard/layout.tsx top bar, nav.tsx tab bar). The screen is drawn with the app's own classes at 390px;
   the vars below scale rem-based spacing, type and radii so 1px = 0.24cqw and it fits any panel as one picture.
   Plays once on load: Easy Apply is pressed, becomes "Applied", the interview card slides in. */
const scale =
  "[--spacing:0.96cqw] [--text-xs:2.88cqw] [--text-sm:3.36cqw] [--text-xl:4.8cqw] [--radius-md:1.44cqw] [--radius-lg:1.92cqw]";
const facts = [
  { icon: icons.pay, label: "Pay", value: "₹38L - ₹52L a year" },
  { icon: icons.jobs, label: "Job type", value: "Full-time" },
  { icon: icons.level, label: "Experience level", value: "Senior" },
];

function Phone() {
  return (
    <div
      role="img"
      aria-label="Hirely AI on a phone: after applying, the job page shows a voice interview ready to take"
      className="aspect-[280/580] w-[min(80cqw,41.5cqh)] [container-type:inline-size]"
    >
      <style>{`
        @keyframes hp-press{0%{transform:scale(1);opacity:1}40%{transform:scale(.97);opacity:1}100%{transform:scale(.97);opacity:0}}
        @keyframes hp-in{from{opacity:0;transform:translateY(2.4cqw)}}
        .hp-a{animation:hp-press .45s cubic-bezier(.23,1,.32,1) 1.1s both}
        .hp-b{animation:hp-in .3s cubic-bezier(.23,1,.32,1) 1.5s both}
        .hp-iv{animation:hp-in .5s cubic-bezier(.23,1,.32,1) 1.9s both}
        @media (prefers-reduced-motion:reduce){.hp-a{animation:none;opacity:0}.hp-b,.hp-iv{animation:none}}
      `}</style>
      <div className="size-full rounded-[15.7cqw] bg-[#1d1d1f] p-[3.2cqw] shadow-[inset_0_0_0_1px_rgba(255,255,255,.16),0_0_0_1px_rgba(0,0,0,.5),0_2px_4px_rgba(0,0,0,.2),0_12px_24px_-4px_rgba(0,0,0,.3),0_40px_80px_-20px_rgba(0,0,0,.6)] light:shadow-[inset_0_0_0_1px_rgba(255,255,255,.2),0_0_0_1px_rgba(0,0,0,.25),0_2px_4px_rgba(0,0,0,.06),0_12px_24px_-6px_rgba(0,0,0,.12),0_40px_80px_-24px_rgba(0,0,0,.22)]">
        <div
          aria-hidden
          className={`${scale} relative flex size-full flex-col overflow-hidden rounded-[12.6cqw] bg-background text-sm text-foreground select-none`}
        >
          {/* Dynamic Island + status bar */}
          <span className="absolute top-[2.9cqw] left-1/2 z-10 h-[8.9cqw] w-[30cqw] -translate-x-1/2 rounded-full bg-black" />
          <div className="flex h-[13cqw] shrink-0 items-center justify-between px-[8.5cqw] pt-[1cqw]">
            <span className="text-[4.6cqw] font-medium tracking-[-0.01em]">9:41</span>
            <span className="flex items-center gap-[1.4cqw]">
              <svg viewBox="0 0 17 11" className="h-[3.4cqw]" fill="currentColor">
                <rect x="0" y="7" width="3" height="4" rx=".8" />
                <rect x="4.6" y="5" width="3" height="6" rx=".8" />
                <rect x="9.2" y="2.6" width="3" height="8.4" rx=".8" />
                <rect x="13.8" y="0" width="3" height="11" rx=".8" />
              </svg>
              <svg viewBox="0 0 15 11" className="h-[3.4cqw]" fill="currentColor">
                <path d="M7.5 2.2c2.1 0 4 .8 5.5 2.2l1.2-1.2A9.4 9.4 0 0 0 7.5.5 9.4 9.4 0 0 0 .8 3.2L2 4.4a7.7 7.7 0 0 1 5.5-2.2Zm0 3.4c1.2 0 2.3.5 3.1 1.2l1.2-1.2a6.1 6.1 0 0 0-8.6 0l1.2 1.2c.8-.7 1.9-1.2 3.1-1.2Zm0 3.4c.4 0 .8.2 1.1.4L7.5 10.6 6.4 9.4c.3-.2.7-.4 1.1-.4Z" />
              </svg>
              <span className="flex h-[3.7cqw] w-[7.4cqw] items-center rounded-[1.2cqw] border-[0.3cqw] border-foreground/40 p-[0.4cqw]">
                <span className="h-full w-[75%] rounded-[0.6cqw] bg-foreground" />
              </span>
            </span>
          </div>

          {/* Phone top bar (app/dashboard/layout.tsx) */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/80 px-4 backdrop-blur">
            <span className="flex items-center gap-2">
              <LogoMark size={20} still className="size-5" />
              <span className="text-sm font-medium tracking-tight">Hirely AI</span>
            </span>
            <span className="flex items-center gap-2">
              <span className={`${btnPrimary} h-8 max-sm:h-8 gap-1 rounded-full px-3`}>
                <Icon d={icons.plus} size={16} className="size-4" />
                Post
              </span>
              <span className="flex size-9 items-center justify-center rounded-full">
                <span className="flex size-8 items-center justify-center rounded-full bg-surface-hover text-xs font-medium text-muted">
                  PS
                </span>
              </span>
            </span>
          </div>

          {/* Job page, as an applicant sees it (components/jobs.tsx) */}
          <div className="min-h-0 flex-1 overflow-hidden">
            <header className="border-b border-border bg-background/80">
              <div className="flex h-12 items-center justify-between px-4">
                <span className="text-sm font-medium">Jobs</span>
                <span className={`${btnOutline} h-8 max-sm:h-8`}>
                  <Icon d={icons.plus} size={14} />
                  Post a job
                </span>
              </div>
              <div className="flex h-10 px-2">
                {["Search", "Saved", "Applied", "Posted"].map((t, i) => (
                  <span
                    key={t}
                    className={`flex items-center px-3 text-sm ${i === 0 ? "font-medium text-foreground" : "text-muted"}`}
                  >
                    <span className="relative flex h-full items-center">
                      {t}
                      {i === 0 && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-link" />}
                    </span>
                  </span>
                ))}
              </div>
            </header>
            <span className="flex h-10 items-center gap-1.5 border-b border-border px-4 text-sm text-muted">
              <Icon d={icons.back} size={16} />
              Back to results
            </span>
            <div className="space-y-4 border-b border-border p-4">
              <div className="flex items-center gap-2 text-sm">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-xs font-medium text-muted">
                  N
                </span>
                <span className="min-w-0 truncate font-medium">Northwind Labs</span>
                <span className="flex shrink-0 items-center gap-1 text-xs text-success">
                  <Icon d={icons.verified} size={14} className="size-3.5" />
                  Verified
                </span>
              </div>
              <div>
                <h2 className="text-xl font-normal text-balance">Senior Backend Engineer</h2>
                <p className="mt-1 text-sm text-muted">Bengaluru (Hybrid) · 2d ago · 48 applicants</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="grid w-full">
                  <span className={`hp-a ${btnPrimary} col-start-1 row-start-1 h-10 max-sm:h-10 w-full`}>
                    Easy Apply
                  </span>
                  <span
                    className={`hp-b ${btn} col-start-1 row-start-1 h-10 max-sm:h-10 justify-self-start border border-border text-muted`}
                  >
                    <Icon d={icons.check} size={14} className="size-3.5" />
                    Applied just now · Submitted
                  </span>
                </div>
                <span className={`${btnOutline} h-10 max-sm:h-10 flex-auto`}>
                  <Icon d={icons.bookmark} size={14} className="size-3.5" />
                  Save
                </span>
                <span className={`${btnGhost} h-10 max-sm:h-10 flex-auto`}>
                  <Icon d={icons.share} size={14} className="size-3.5" />
                  Share
                </span>
              </div>
              <section className="hp-iv space-y-3 rounded-lg border border-border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">Voice interview</p>
                  <p className="text-xs text-muted">3 questions · 5 min · Open until Dec 18, 2026, 6:00 PM</p>
                </div>
                <p className="text-xs text-muted">
                  We emailed you the link with your own candidate ID and password. Check your inbox (and spam) for the
                  email from Hirely AI.
                </p>
              </section>
            </div>
            <section className="border-b border-border p-4">
              <h3 className="mb-3 text-sm font-medium">Job details</h3>
              <dl className="grid gap-y-4">
                {facts.map((f) => (
                  <div key={f.label} className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border text-muted">
                      <Icon d={f.icon} size={16} className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <dt className="text-xs text-muted">{f.label}</dt>
                      <dd className="text-sm font-medium">{f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          {/* Bottom tab bar (components/nav.tsx): icons only on phones, Jobs is the open section */}
          <nav className="flex shrink-0 justify-around border-t border-border bg-background">
            {navItems.map(({ slug, icon }) => (
              <span
                key={slug}
                className={`relative flex h-14 flex-1 items-center justify-center ${slug === "jobs" ? "text-foreground" : "text-muted"}`}
              >
                <span className="relative flex">
                  <Icon d={icon} size={20} className="size-5" />
                  {slug === "notifications" && (
                    <span className="hp-iv absolute -top-[1.9cqw] -right-[2.4cqw] h-[4.3cqw] min-w-[4.3cqw] rounded-full bg-danger px-[1cqw] text-center text-[2.9cqw] leading-[4.3cqw] font-medium text-background">
                      1
                    </span>
                  )}
                </span>
              </span>
            ))}
          </nav>
          <div className="flex h-[5.5cqw] shrink-0 items-start justify-center bg-background">
            <span className="h-[1.4cqw] w-[36cqw] rounded-full bg-foreground/80" />
          </div>
        </div>
      </div>
    </div>
  );
}
