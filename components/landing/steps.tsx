"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Fit } from "./fit";
import { svStyles, VIEWS } from "./steps-views";
import { body, h2, iconProps, pad, panel, pillSecondary, wrap } from "./ui";

/* How hiring works, as an accordion with a product pane that follows the open step (Rex's "agents" section).
   Auto-advance is the progress bar's own CSS animation: when it ends, the next step opens. Pausing is
   animation-play-state (hover, keyboard focus, off-screen, hidden tab), and under reduced motion the bar is
   display:none, so it never runs and the list only changes on click. */

const ease = "ease-[cubic-bezier(0.23,1,0.32,1)]";
const STEPS = [
  { title: "Describe the role.", body: "Write the job description. It becomes the rubric for scoring." },
  {
    title: "Verify your organization.",
    body: "Confirm a work email on your company's domain. Only verified pages post jobs.",
  },
  {
    title: "Publish the position.",
    body: "Pick a voice interview, timed test or AI interview, set a closing date, go live.",
  },
  { title: "Receive applications.", body: "Candidates apply with a profile their resume already filled in." },
  {
    title: "Let the AI run first rounds.",
    body: "Each applicant gets a five-minute spoken interview, on their schedule.",
  },
  { title: "Review the ranked shortlist.", body: "Score, fit, strengths and concerns for each candidate, best first." },
];

export function Steps() {
  const [open, setOpen] = useState(0);
  const [running, setRunning] = useState(false);
  const ref = useRef<HTMLElement>(null);

  // Only advance while the section is on screen and the tab is visible
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let seen = false;
    const sync = () => setRunning(seen && !document.hidden);
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      sync();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return (
    <section ref={ref} aria-labelledby="steps-title" className={`${panel} group/steps relative`}>
      {/* Dot grid behind the product pane, fading in from the copy side (Rex's agents section) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[55%] bg-[radial-gradient(color-mix(in_oklab,var(--muted)_35%,transparent)_1px,transparent_1px)] bg-size-[16px_16px] [mask-image:linear-gradient(to_right,transparent,#000_25%)] lg:block"
      />
      <div
        className={`${wrap} ${pad} relative grid gap-x-[clamp(32px,6vw,96px)] gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]`}
      >
        <div>
          <h2 id="steps-title" className={`${h2} lg:max-w-[12ch]`}>
            Hiring, start to shortlist
          </h2>
          <ol className="mt-8 lg:mt-10">
            {STEPS.map((s, i) => {
              const isOpen = i === open;
              return (
                <li key={s.title}>
                  <h3>
                    <button
                      type="button"
                      id={`step-${i}`}
                      aria-expanded={isOpen}
                      aria-controls={`step-${i}-body`}
                      onClick={() => setOpen(i)}
                      className={`flex w-full items-center gap-3 rounded-md py-2.5 text-left text-(length:--fs-body-lg) leading-[1.3] tracking-[-0.01em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring ${isOpen ? "text-foreground" : "text-muted hover:text-foreground"}`}
                    >
                      <ChevronRight
                        size={16}
                        {...iconProps}
                        className={`shrink-0 transition-transform duration-200 ${ease} ${isOpen ? "rotate-90" : ""}`}
                      />
                      {s.title}
                    </button>
                  </h3>
                  <div
                    id={`step-${i}-body`}
                    role="region"
                    aria-labelledby={`step-${i}`}
                    inert={!isOpen}
                    className={`grid transition-[grid-template-rows,opacity] duration-250 ${ease} motion-reduce:transition-none ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                  >
                    <div className="overflow-hidden">
                      <p className={`${body} max-w-[44ch] pt-0.5 pb-4 pl-7 text-muted text-pretty`}>{s.body}</p>
                      {isOpen && (
                        <div className="mb-3 ml-7 h-px bg-border motion-reduce:hidden">
                          <div
                            onAnimationEnd={() => setOpen((open + 1) % STEPS.length)}
                            style={{ animationPlayState: running ? undefined : "paused" }}
                            className="h-full origin-left animate-[hero-fill_5s_linear] bg-foreground/60 group-hover/steps:[animation-play-state:paused] group-has-[:focus-visible]/steps:[animation-play-state:paused]"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        {/* The pane: a browser window like the hero's. Every view is stacked in one grid cell; the open one gets
            data-on, which (re)starts its entrance animation each time the step opens. Drawn at desktop size and
            scaled to the column, so phones see the same window (436 = 26 toolbar + 480 × .85 view + borders) */}
        <div aria-hidden className="min-w-0 lg:row-span-2 lg:self-center">
          <style>{svStyles}</style>
          <Fit width={640} height={436} max={1.15} className="mx-auto">
            <div className="overflow-hidden rounded-[10px] border border-[#404040] bg-background light:border-[#E5E5E5]">
              <div className="flex h-[26px] items-center border-b border-[#404040] bg-[#262626] px-2.5 light:border-[#E5E5E5] light:bg-white">
                <div className="flex flex-1 items-center gap-[4px]">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="size-[6px] rounded-full bg-[#404040] light:bg-[#E5E5E5]" />
                  ))}
                </div>
                <div className="grid h-[15px] w-[70%] max-w-[300px] items-center rounded-[3px] bg-[#404040] px-2 text-center text-[8px] leading-none text-[#A3A3A3] *:[grid-area:1/1] light:bg-[#E5E5E5]">
                  {VIEWS.map((v, i) => (
                    <span
                      key={i}
                      className={`truncate transition-opacity duration-200 ${i === open ? "" : "opacity-0"}`}
                    >
                      {v.pane}
                    </span>
                  ))}
                </div>
                <div className="flex-1" />
              </div>
              {/* Views run past the window's fixed height; fade the cut so it reads as a scrolled page */}
              <div className="grid text-sm [zoom:.85] [mask-image:linear-gradient(to_bottom,#000_82%,transparent)] *:[grid-area:1/1]">
                {VIEWS.map(({ View }, i) => (
                  <div
                    key={i}
                    data-on={i === open && running ? "" : undefined}
                    className={`h-[480px] transition-opacity duration-200 ${i === open ? "" : "opacity-0"}`}
                  >
                    <View on={i === open && running} />
                  </div>
                ))}
              </div>
            </div>
          </Fit>
        </div>

        <div>
          <p className={`${body} max-w-[44ch] text-pretty text-muted`}>
            Candidates hear back fast. You meet only the people who fit.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/sign-up" className={pillSecondary}>
              Post a job
            </Link>
            <a href="#evaluation" className={pillSecondary}>
              How scoring works
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
