"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useSyncExternalStore, type ReactNode } from "react";
import { Logo } from "./hero-logo";
import { MadeBy } from "./made-by";
import { Icon, icons } from "./ui";

/** The interview and onboarding main action: the app's Quartz key at its 40px size. */
export const primary =
  "tx-primary inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-[box-shadow,scale,opacity] duration-[120ms] ease-(--ease-step) active:duration-[60ms] motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50";

/** Title left, card centre, steps right; the faint rules frame the card column, like the reference. Also used by the interview flow. */
export function StepFrame({
  title,
  steps,
  current,
  stepKey,
  action,
  children,
}: {
  title: string;
  steps: string[];
  current: number;
  stepKey: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <div className="flex min-h-dvh flex-1 flex-col sm:min-h-screen">
      <header className="flex h-16 items-center justify-between px-4 sm:px-8">
        <span className="flex items-center gap-2.5">
          <Logo size={20} />
          <span className="text-sm font-medium tracking-tight">Hirely AI</span>
        </span>
        {action}
      </header>

      <div className="grid flex-1 border-t border-dashed border-border lg:grid-cols-[1fr_minmax(0,680px)_1fr]">
        <aside className="hidden justify-end px-8 pt-18 lg:flex">
          <p className="text-sm font-medium">{title}</p>
        </aside>

        <main className="border-dashed border-border px-4 py-8 sm:py-10 lg:border-x lg:px-6">
          <p className="mb-2 text-xs text-muted lg:hidden">
            {current < steps.length ? `Step ${current + 1} of ${steps.length} · ${steps[current]}` : "All steps done"}
          </p>
          <ol className="mb-6 flex items-center gap-2 lg:hidden" aria-hidden>
            {steps.map((label, i) => (
              <li
                key={label}
                className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= current ? "bg-foreground" : "bg-border"}`}
              >
                <span className="sr-only">{label}</span>
              </li>
            ))}
          </ol>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stepKey}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="border border-border bg-background p-6 sm:p-8"
            >
              {children}
            </motion.div>
          </AnimatePresence>
          <MadeBy className="mt-6 text-center" />
        </main>

        <aside className="hidden px-8 pt-18 lg:block">
          <ol className="space-y-3 text-sm" aria-label="Progress">
            {steps.map((label, i) => (
              <li
                key={label}
                aria-current={i === current ? "step" : undefined}
                className={`flex items-center gap-2.5 ${i === current ? "font-medium text-foreground" : "text-muted"}`}
              >
                {i < current ? (
                  <Icon d={icons.check} size={14} className="text-success" />
                ) : (
                  <span className={`mx-[4px] size-1.5 rounded-full ${i === current ? "bg-foreground" : "bg-border"}`} />
                )}
                {label}
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

// The theme showing now: a saved choice on <html data-theme>, else the OS. Re-read when either changes.
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : !matchMedia("(prefers-color-scheme: light)").matches;
};
function onThemeChange(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const mq = matchMedia("(prefers-color-scheme: light)");
  mq.addEventListener("change", cb);
  return () => (mo.disconnect(), mq.removeEventListener("change", cb));
}

/** Flips light/dark, starting from whatever is showing now (a saved choice, or the OS). */
export function ThemeToggle() {
  const dark = useSyncExternalStore(onThemeChange, isDark, () => null); // null on the server
  return (
    <button
      type="button"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => {
        const next = dark ? "light" : "dark";
        // Same cookie write as account-menu's applyTheme. Inlined so interview screens don't load Clerk.
        document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
        document.documentElement.dataset.theme = next;
      }}
      className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border text-muted sm:size-8 transition-[background-color,color,transform,scale] duration-150 outline-none hover:bg-surface hover:text-foreground motion-safe:active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon d={dark === false ? icons.moon : icons.sun} size={16} />
    </button>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="enter-up flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/8 px-3 py-2 text-sm text-danger"
    >
      <Icon d={icons.alert} size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

export function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h1 className="font-display text-xl font-normal">{title}</h1>
      <p className="mt-1 text-sm text-muted">{sub}</p>
    </div>
  );
}
