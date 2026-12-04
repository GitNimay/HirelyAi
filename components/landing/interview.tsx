"use client";
import { useEffect, useRef, useState } from "react";
import { Logo, Orb, cx, useReducedMotion } from "../hero-screens/shared";
import { fitScale, useFitOn } from "./fit";
import { caption, featBody, featTitle, lede, pad, panel, strong, wrap } from "./ui";

/* The AI first interview. Left: the copy and two feature icons, drawn here so their parts can move (evaluation.tsx
   imports the other pair). Right: the real voice round, replicated. */

/* ---- Feature icons: one family. Line icons with one moving part each ---- */

export const iconCss = `
.fi{display:block;width:32px;height:32px;overflow:visible}
.fi *{transform-box:view-box}
.fi-bar{transform-box:fill-box;transform-origin:center;transform:scaleY(var(--h));animation:fi-bar 1.5s ease-in-out var(--d) infinite}
.fi-hand{transform-origin:12px 13.5px;animation:fi-sweep 5s cubic-bezier(.65,0,.35,1) infinite}
.fi-needle{transform-origin:12px 16px;transform:rotate(28deg);animation:fi-swing 6s ease-in-out infinite}
.fi-beam{transform-origin:12px 7px;animation:fi-tip 5s ease-in-out infinite}
.fi-pan-l{transform-origin:4px 7px;animation:fi-untip 5s ease-in-out infinite}
.fi-pan-r{transform-origin:20px 7px;animation:fi-untip 5s ease-in-out infinite}
.fi-off *{animation-play-state:paused!important}
@media (hover:hover) and (pointer:fine){
.fi-host:hover .fi-bar{animation-duration:.7s}
.fi-host:hover .fi-hand{animation-duration:1.8s}
.fi-host:hover .fi-needle{animation-duration:2.4s}
.fi-host:hover :is(.fi-beam,.fi-pan-l,.fi-pan-r){animation-duration:2s}
}
@keyframes fi-bar{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}
@keyframes fi-sweep{0%{transform:rotate(0)}80%,100%{transform:rotate(360deg)}}
@keyframes fi-swing{0%,100%{transform:rotate(-58deg)}30%{transform:rotate(38deg)}55%{transform:rotate(16deg)}80%{transform:rotate(52deg)}}
@keyframes fi-tip{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(5deg)}}
@keyframes fi-untip{0%,100%{transform:rotate(7deg)}50%{transform:rotate(-5deg)}}
@media (prefers-reduced-motion:reduce){.fi *{animation:none!important}.fi-beam{transform:rotate(-4deg)}.fi-pan-l,.fi-pan-r{transform:rotate(4deg)}}
`;

/* Icons loop forever, so each pauses while off screen */
function useOffscreenPause() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => el.classList.toggle("fi-off", !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

const stroke = { fill: "none", strokeWidth: 1.25, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function WaveIcon() {
  const ref = useOffscreenPause();
  const bars = [
    [4, 0.3, "-0.9s"],
    [8, 0.65, "-0.4s"],
    [12, 1, "0s"],
    [16, 0.55, "-0.7s"],
    [20, 0.3, "-1.1s"],
  ] as const;
  return (
    <svg ref={ref} viewBox="0 0 24 24" aria-hidden className="fi" {...stroke} strokeWidth={1.5}>
      <g stroke="currentColor">
        {bars.map(([x, h, d]) => (
          <line
            key={x}
            x1={x}
            x2={x}
            y1="4"
            y2="20"
            className="fi-bar"
            opacity={0.45 + h * 0.55}
            style={{ "--h": h, "--d": d } as React.CSSProperties}
          />
        ))}
      </g>
    </svg>
  );
}

export function StopwatchIcon() {
  const ref = useOffscreenPause();
  return (
    <svg ref={ref} viewBox="0 0 24 24" aria-hidden className="fi" stroke="currentColor" {...stroke}>
      <circle cx="12" cy="13.5" r="8" />
      <path d="M10 2.5h4M12 2.5v3" />
      <path d="m18.4 7.6 1.2-1.2" opacity={0.5} />
      <g className="fi-hand">
        <line x1="12" y1="13.5" x2="12" y2="8.5" strokeWidth="1.75" />
      </g>
      <circle cx="12" cy="13.5" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function GaugeIcon() {
  const ref = useOffscreenPause();
  return (
    <svg ref={ref} viewBox="0 0 24 24" aria-hidden className="fi" stroke="currentColor" {...stroke}>
      <path d="M3 16a9 9 0 0 1 18 0" strokeWidth="1.75" opacity={0.4} />
      <g className="fi-needle">
        <line x1="12" y1="16" x2="12" y2="8.5" />
      </g>
      <circle cx="12" cy="16" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ScaleIcon() {
  const ref = useOffscreenPause();
  const pan = (x: number, o: number, cls: string) => (
    <g className={cls} opacity={o} style={{ fill: "color-mix(in srgb, currentColor 20%, transparent)" }}>
      <path d={`M${x} 7 ${x - 2.5} 14M${x} 7l2.5 7`} fill="none" />
      <path d={`M${x - 2.5} 14a2.5 2.5 0 0 0 5 0z`} />
    </g>
  );
  return (
    <svg ref={ref} viewBox="0 0 24 24" aria-hidden className="fi" stroke="currentColor" {...stroke}>
      <path d="M12 7v14M8 21h8" />
      <g className="fi-beam">
        <path d="M4 7h16" />
        {pan(4, 1, "fi-pan-l")}
        {pan(20, 0.55, "fi-pan-r")}
      </g>
      <circle cx="12" cy="7" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

const FEATURES = [
  { Icon: WaveIcon, title: "Voice interview", body: "A spoken first round. Nothing to schedule." },
  { Icon: StopwatchIcon, title: "Timed assessment", body: "Or swap in a timed multiple-choice test." },
];

/* ---- The voice round ---- */

const SCRIPTS = [
  {
    q: "Tell me about a time you had to ship something against a hard deadline. What did you cut, and why?",
    a: "Last quarter we had a launch tied to a partner event, so we cut the admin views…",
  },
  {
    q: "How did you decide the admin views could wait?",
    a: "Partners never saw them, and we could still ship fixes by hand if needed…",
  },
];
// Steps per question: interviewer speaks, candidate answers (typed), hold, clear
const HOLD = [3600, 3200, 2000, 350];
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
const show = (on: boolean) => ({ opacity: on ? 1 : 0, transform: on ? "none" : "translateY(4px)" });
const fade = { transition: "opacity .3s cubic-bezier(.23,1,.32,1), transform .3s cubic-bezier(.23,1,.32,1)" };
const ringCss = `
.vm-ring{position:absolute;inset:14px;border-radius:9999px;border:1px solid var(--link);opacity:0;pointer-events:none}
.vm-on .vm-ring{animation:vm-ring 2.4s cubic-bezier(.23,1,.32,1) infinite}
.vm-on .vm-ring+.vm-ring{animation-delay:1.2s}
@keyframes vm-ring{0%{transform:scale(.8);opacity:.5}100%{transform:scale(1.35);opacity:0}}
@media (prefers-reduced-motion:reduce){.vm-ring{animation:none!important}}
`;
const CHAR_MS = 32;

/* The real five-minute voice round (components/screening/voice.tsx Live inside step-frame.tsx) as it renders on a laptop:
   a browser window drawn at a fixed 1120x700 and scaled by container units, so the whole window sits on the panel art
   at any width. Loops one question and answer while on screen. */
function VoiceMock() {
  const root = useRef<HTMLDivElement>(null);
  // The window is drawn at 1120px and scaled to the box; useFitOn covers browsers that can't divide lengths in CSS
  useFitOn(root, 1120);
  const [visible, setVisible] = useState(false);
  const reduced = useReducedMotion();
  const run = visible && reduced === false;
  // seq counts steps across questions; it starts on the finished first answer so the still frame is complete
  const [seq, setSeq] = useState(1);
  const [left, setLeft] = useState(222);
  const [typed, setTyped] = useState(0);
  const step = seq % 4;
  const { q, a } = SCRIPTS[Math.floor(seq / 4) % SCRIPTS.length];
  const speaking = step === 0;
  const answer = !run || step >= 2 ? a : a.slice(0, typed);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!run) return;
    const t = setTimeout(() => {
      if (step === 3) setTyped(0);
      setSeq((n) => n + 1);
    }, HOLD[step]);
    return () => clearTimeout(t);
  }, [run, seq, step]);
  useEffect(() => {
    if (!run) return;
    if (step !== 1) return;
    const t = setInterval(() => setTyped((n) => n + 1), CHAR_MS);
    return () => clearInterval(t);
  }, [run, step]);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setLeft((n) => (n <= 1 ? 300 : n - 1)), 1000);
    return () => clearInterval(t);
  }, [run]);
  // The shared Orb takes its state from an "orb" event on its wrapper
  useEffect(() => {
    root.current
      ?.querySelector("[data-anim=orb]")
      ?.dispatchEvent(
        new CustomEvent("orb", { detail: { state: speaking ? "composing" : "listening", paused: !run } }),
      );
  }, [run, speaking]);

  return (
    <div
      ref={root}
      className="relative aspect-[1120/700] w-[min(calc(100cqw-2*clamp(16px,4cqw,40px)),calc((100cqh-2*clamp(16px,4cqw,40px))*1120/700))] overflow-hidden rounded-[clamp(6px,1cqw,12px)] border border-border bg-background shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)] @container"
    >
      <style>{ringCss}</style>
      <div
        className="absolute top-0 left-0 flex h-[700px] w-[1120px] origin-top-left flex-col text-[14px] leading-5 text-foreground"
        style={{
          transform: fitScale(1120),
          fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
        }}
      >
        <div className="relative flex h-10 shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-3 rounded-full bg-border" />
          ))}
          <span className="absolute top-1/2 left-1/2 flex h-6 w-[380px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md bg-background text-[12px] text-muted">
            hire-excellence.n1m35h.in/interview
          </span>
        </div>
        <header className="flex h-16 shrink-0 items-center justify-between px-8">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="text-sm font-medium tracking-tight">Hirely AI</span>
          </span>
          <span className="flex items-center gap-4">
            <span className="text-[13px] text-muted">Northwind Labs</span>
            <span className="flex size-8 items-center justify-center rounded-md border border-border text-muted">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9" />
              </svg>
            </span>
          </span>
        </header>
        <div className="flex-1 border-t border-dashed border-border">
          <div className="mx-auto h-full w-[680px] border-x border-dashed border-border px-6 py-8">
            <p className="mb-2 text-xs text-muted">Step 5 of 5 · Interview</p>
            <div className="mb-6 flex items-center gap-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="h-1 flex-1 rounded-full bg-foreground" />
              ))}
            </div>
            <div className="flex flex-col items-center gap-4 border border-border bg-background px-8 pt-5 pb-6 text-center">
              <div className="flex w-full items-center justify-between border-b border-border pb-4 text-[13px] text-muted">
                <span className="flex items-center gap-2">
                  <span className={cx("size-2 rounded-full bg-danger", run && "animate-pulse")} />
                  Live
                </span>
                <span className={cx("tabular-nums", left <= 30 && "font-medium text-danger")}>{mmss(left)} left</span>
              </div>
              <div className={cx("relative flex size-32 items-center justify-center", run && speaking && "vm-on")}>
                <span className="vm-ring" />
                <span className="vm-ring" />
                <Orb state="listening" className="flex items-center justify-center" scale="scale-[1.9]" />
              </div>
              <div className="h-[130px] w-full space-y-2.5">
                <p className="text-[15px] font-medium transition-colors duration-300">
                  {speaking ? "Speaking" : "Listening"}
                </p>
                <p
                  className="mx-auto max-w-[580px] text-[20px] leading-snug tracking-tight text-balance"
                  style={{ ...show(step < 3), ...fade }}
                >
                  {q}
                </p>
                <p
                  className="mx-auto max-w-[580px] text-[14px] leading-snug text-muted"
                  style={{ ...show(step >= 1 && step < 3), ...fade }}
                >
                  You: {answer}
                </p>
              </div>
              <span className="inline-flex h-11 w-full items-center justify-center rounded-md border border-danger/50 px-4 text-[14px] font-medium text-danger">
                End interview
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Interview() {
  return (
    <section aria-labelledby="interview-title" className="grid gap-2 lg:grid-cols-2">
      <style>{iconCss}</style>
      <div className={`${panel} flex items-center`}>
        <div className={`${wrap} ${pad}`}>
          <h2 id="interview-title" className={`${lede} max-w-[34ch]`}>
            <span className={strong}>Every applicant gets a first interview.</span>
          </h2>
          <p className={`${lede} mt-4 max-w-[38ch]`}>
            An AI voice agent talks to each applicant for about five minutes, any time before the closing date.
          </p>
          <div className="mt-[clamp(36px,5vw,64px)] grid grid-cols-2 gap-x-6 gap-y-10 sm:gap-8">
            {FEATURES.map(({ Icon: FeatIcon, title, body }) => (
              <div key={title} className="fi-host">
                <FeatIcon />
                <h3 className={`${featTitle} mt-5`}>{title}</h3>
                <p className={`${featBody} mt-1.5`}>{body}</p>
              </div>
            ))}
          </div>
          <p className={`${caption} mt-[clamp(36px,5vw,64px)] text-muted`}>
            Need more depth? An AI interview adds coding and whiteboard rounds.
          </p>
        </div>
      </div>

      <div
        aria-hidden
        className="relative aspect-[4/3] overflow-hidden rounded-[clamp(14px,1.1vw,20px)] grid place-items-center bg-[url(/landing/bg-dull.webp)] bg-cover bg-center [container-type:size] select-none lg:order-first lg:aspect-auto lg:min-h-[680px]"
      >
        <VoiceMock />
      </div>
    </section>
  );
}
