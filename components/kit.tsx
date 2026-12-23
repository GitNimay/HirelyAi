"use client";

import { useRouter } from "next/navigation";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  usePresence,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { FluidHoverHighlight, spring, useFluidHover } from "@/lib/fluid-hover";
import { cn } from "@/lib/utils";
import { useAgoTick } from "./clock";
import { backBtn, btnDanger, btnGhost, btnOutline, btnPrimary, fmt, Icon, icons } from "./ui";

/** Shared client pieces: dialog, confirm, toasts, menu, tabs, back button, clamped text. */

/** Native <dialog>: focus trap, Escape and inert background for free. Focuses `[data-autofocus]` when present.
 *  On phones it is a sheet that rises from the bottom edge (.sheet in globals.css); `full` makes that sheet nearly
 *  full height, so a text field at its top stays above the on-screen keyboard (the composer). `card` keeps the
 *  centred card on phones too (the landing page's demo video). Quartz's shell: a grey frame holding the title and
 *  content on one paper card; `footer` (every dialog's buttons) sits on the grey below it. No header bar or divider:
 *  the title and a quiet close button over the content, which pads itself `px-6 pb-6 pt-3`. `bare` drops the title
 *  row: confirms (ask) and the post dialog, whose composer heads itself.
 *  Mount it inside `<AnimatePresence>` and it fades out when its owner removes it, however that happened (Escape, the
 *  backdrop, Cancel, a finished save); without one it still works and just closes at once. */
export function Modal({
  title,
  onClose,
  wide,
  full,
  card,
  bare,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  full?: boolean;
  card?: boolean;
  bare?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [present, gone] = usePresence();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (present) {
      if (el.open) return;
      el.showModal();
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      return;
    }
    // Closing first hands focus and the page back right away; the CSS fade (.modal) plays out on top
    el.close();
    let current = true;
    void Promise.allSettled(el.getAnimations?.().map((a) => a.finished) ?? []).then(() => current && gone());
    return () => {
      current = false;
    };
  }, [present, gone]);
  return (
    <dialog
      ref={ref}
      // Escape asks the owner to close, so one that refuses (busy) keeps its dialog. A file input's own `cancel`
      // bubbles here too: not ours.
      onCancel={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      onClose={() => present && onClose()}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={title}
      role={bare && !full ? "alertdialog" : undefined}
      className={`modal ${card ? "max-sm:max-h-[85dvh] max-sm:overflow-y-auto" : full ? "sheet sheet-full" : "sheet"} m-auto w-[calc(100%-2rem)] rounded-xl border border-border bg-surface-frame p-1 text-foreground shadow-(--shadow-pop) backdrop:bg-black/60 light:backdrop:bg-black/30 ${wide ? "max-w-4xl" : full ? "max-w-[35rem]" : bare ? "max-w-md" : "max-w-lg"}`}
    >
      <div className="min-h-full rounded-md border border-border bg-background">
        {!bare && (
          <div className="flex items-center justify-between gap-3 pb-1 pl-5 pr-3 pt-4">
            <h2 className="min-w-0 truncate text-base font-medium tracking-[-0.015em]">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className={`${btnGhost} px-2 max-sm:w-10`}>
              <Icon d={icons.close} size={16} />
            </button>
          </div>
        )}
        {children}
      </div>
      {footer && (
        <div className="flex min-h-11 flex-wrap items-center justify-end gap-2 pt-2 pb-1 pl-3 pr-1">{footer}</div>
      )}
    </dialog>
  );
}

/** `undo` marks an action that reverses what the toast reports (kept for callers; Quartz draws every action the same). */
type ToastAction = { label: string; run: () => void; undo?: boolean };
/** `live`: stays until its owner closes it. `progress` (0 to 1) fills the bottom edge and prints a percentage. */
type Toast = {
  id: number;
  text: string;
  tone?: "error";
  actions: ToastAction[];
  live?: boolean;
  progress?: MotionValue<number>;
};
type Ask = { title: string; body?: string; confirm: string; danger?: boolean; resolve: (ok: boolean) => void };

let pushToast: ((t: Toast) => void) | null = null;
let dropToast: ((id: number) => void) | null = null;
let openAsk: ((a: Ask) => void) | null = null;

/** A short message at the bottom-right of the screen, announced to screen readers. Pass "error" for failures,
 *  and an optional action ("See it", "Again") shown as a small button after the message. */
export function toast(text: string, tone?: "error", action?: ToastAction) {
  pushToast?.({ id: Date.now() + Math.random(), text, tone, actions: action ? [action] : [] });
}

/** A toast for work in progress: call again with the same `id` to change it, and with null to close it. */
export function liveToast(id: number, t: Omit<Toast, "id" | "live"> | null) {
  if (t) pushToast?.({ ...t, id, live: true });
  else dropToast?.(id);
}

/** A live toast's percentage and its line along the bottom edge. Motion values, so updates never re-render the toasts. */
function ToastProgress({ value }: { value: MotionValue<number> }) {
  const scaleX = useSpring(value, { stiffness: 140, damping: 28 });
  const percent = useTransform(scaleX, (v) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`);
  return (
    <>
      <motion.span aria-hidden className="w-9 shrink-0 text-right tabular-nums text-muted">
        {percent}
      </motion.span>
      <motion.span
        role="progressbar"
        aria-label="Upload progress"
        style={{ scaleX }}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-link"
      />
    </>
  );
}

const TOAST_MS = 4000;
const onVisibility = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};

/** Quartz toast: a paper card with the frame line and the overlay shadow; a failure says so with an icon and red text.
 *  Its countdown waits while you point at it, tab into it, or look at another browser tab. Flick it back toward the
 *  edge it came from to dismiss it; a live one belongs to its owner and stays. */
function ToastCard({ t, phone, dismiss }: { t: Toast; phone: boolean; dismiss: (id: number) => void }) {
  const reduce = useReducedMotion();
  const [held, setHeld] = useState(false);
  const away = useSyncExternalStore(
    onVisibility,
    () => document.hidden,
    () => false,
  );
  const paused = held || away;
  const left = useRef(TOAST_MS);
  useEffect(() => {
    if (t.live || paused) return;
    const start = Date.now();
    const timer = setTimeout(() => dismiss(t.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - start;
    };
  }, [t.id, t.live, paused, dismiss]);
  // Toasts enter from the edge they sit on: the right on wider screens, the top on phones
  const from = phone ? { y: -12 } : { x: 16 };
  return (
    <motion.div
      layout={!reduce}
      initial={reduce ? { opacity: 0 } : { opacity: 0, ...from, scale: 0.96 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      exit={{ opacity: 0, ...(reduce ? {} : { ...from, scale: 0.96 }), transition: spring.moderate.exit }}
      transition={reduce ? { duration: 0.12 } : spring.slow}
      drag={t.live ? false : phone ? "y" : "x"}
      dragConstraints={{ top: 0, right: 0, bottom: 0, left: 0 }}
      dragElastic={phone ? { top: 1, bottom: 0.08 } : { right: 1, left: 0.08 }}
      onDragEnd={(_, { offset, velocity }) => {
        const [far, fast] = phone ? [-offset.y, -velocity.y] : [offset.x, velocity.x];
        if (far > 48 || fast > 400) dismiss(t.id);
      }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto relative flex max-w-full items-center gap-3 overflow-hidden rounded-xl border border-border bg-surface py-2 pl-4 pr-4 text-sm font-medium text-foreground shadow-(--shadow-pop) has-[button]:pr-2"
    >
      <p className={cn("flex min-w-0 items-start gap-2", t.tone && "text-danger")}>
        {t.tone && <Icon d={icons.alert} size={16} className="mt-0.5 shrink-0" />}
        {/* Two lines before cutting off, so a phone shows the whole message */}
        <span className="line-clamp-2 min-w-0 break-words">{t.text}</span>
      </p>
      {t.progress && <ToastProgress value={t.progress} />}
      {t.actions.length > 0 && (
        <span className="flex shrink-0 gap-1.5">
          {t.actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                if (!t.live) dismiss(t.id);
                a.run();
              }}
              className={cn(btnOutline, "h-6 px-2 text-xs max-sm:h-6")}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
      {/* the time left, draining along the bottom edge */}
      {!t.live && (
        <span
          aria-hidden
          style={{ animationDuration: `${TOAST_MS}ms`, animationPlayState: paused ? "paused" : "running" }}
          className="toast-drain pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-muted/50 motion-reduce:hidden"
        />
      )}
    </motion.div>
  );
}

/** Styled replacement for window.confirm. Resolves true when the action is confirmed. */
export function ask(o: Omit<Ask, "resolve">): Promise<boolean> {
  return new Promise((resolve) => (openAsk ? openAsk({ ...o, resolve }) : resolve(window.confirm(o.title))));
}

/** Renders toasts and confirm dialogs; mounted once in the root layout. */
export function Feedback() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [q, setQ] = useState<Ask | null>(null);
  const phone = useClientValue(() => matchMedia("(width < 40rem)").matches, false);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);

  useEffect(() => {
    pushToast = (t) => {
      setToasts((ts) => {
        if (ts.some((x) => x.id === t.id)) return ts.map((x) => (x.id === t.id ? t : x));
        const recent = ts.filter((x) => !x.live).slice(-2); // live ones are never pushed out
        return [...ts.filter((x) => x.live || recent.includes(x)), t];
      });
    };
    dropToast = dismiss;
    openAsk = setQ;
    return () => {
      pushToast = dropToast = openAsk = null;
    };
  }, [dismiss]);

  const answer = (ok: boolean) => {
    q?.resolve(ok);
    setQ(null);
  };

  return (
    <>
      {/* Bottom-right; newest at the bottom, springs in from the right, older ones glide up. Phones: top centre under
          the status bar (clear of thumbs, the tab bar and the compose button), newest on top, dropping in */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] z-50 flex flex-col-reverse items-center gap-2 sm:inset-x-auto sm:top-auto sm:bottom-6 sm:right-6 sm:flex-col sm:items-end"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <ToastCard key={t.id} t={t} phone={phone} dismiss={dismiss} />
          ))}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {q && (
          <Modal
            title={q.title}
            bare
            onClose={() => answer(false)}
            footer={
              <>
                <button type="button" data-autofocus className={btnOutline} onClick={() => answer(false)}>
                  Cancel
                </button>
                <button type="button" className={q.danger ? btnDanger : btnPrimary} onClick={() => answer(true)}>
                  {q.confirm}
                </button>
              </>
            }
          >
            <div className="p-5">
              <h2 className="flex items-center gap-2.5 text-base font-medium tracking-[-0.015em]">
                {q.danger && <Icon d={icons.diamondAlert} size={18} className="shrink-0 text-danger" />}
                {q.title}
              </h2>
              {q.body && <p className="mt-2.5 text-sm/relaxed text-muted">{q.body}</p>}
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Menu button (WAI-ARIA APG): opening focuses the first item, arrows / Home / End move, Escape returns to the button.
 * Children are the items, each with role="menuitem" (closes on click) or "menuitemradio" (stays open).
 */
export function Menu({
  label,
  button,
  className,
  panelClassName,
  onOpen,
  children,
}: {
  label: string;
  button: ReactNode;
  className: string;
  panelClassName: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hover = useFluidHover(panel, { selector: '[role^="menuitem"]' });
  const items = () => Array.from(box.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);

  // Items fade up one after another: each gets its index before first paint, the stagger itself is CSS (.dd / .dd-item)
  useLayoutEffect(() => {
    if (open)
      panel.current
        ?.querySelectorAll<HTMLElement>('[role^="menuitem"]')
        .forEach((el, i) => el.style.setProperty("--i", String(i)));
  }, [open]);

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 } as Record<string, number>)[e.key];
    if (to !== undefined) {
      e.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
  }

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onClick={(e) => (e.target as HTMLElement).closest('[role="menuitem"]') && setOpen(false)}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen((o) => !o);
        }}
        className={className}
      >
        {button}
      </button>
      {/* Always mounted so it can grow open and shut; inert while closed keeps its items out of the tab order */}
      <div
        data-open={open || undefined}
        inert={!open}
        className={cn(
          "dd absolute z-20 rounded-xl border border-border bg-surface text-sm shadow-(--shadow-pop) max-sm:max-w-[calc(100vw-2rem)]",
          panelClassName,
        )}
      >
        <div>
          <div
            ref={panel}
            role="menu"
            aria-label={label}
            {...hover.handlers}
            // the highlight follows keyboard focus too, so arrows glide like the pointer does
            onFocus={(e) => e.target.matches('[role^="menuitem"]') && hover.show(e.target)}
            className="relative p-1"
          >
            <FluidHoverHighlight hover={hover} className="rounded-sm" />
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Dropdown select (WAI-ARIA listbox) that opens like Menu. A hidden native <select> carries `name`/`required`/the
 * form value and fires a real change event, so FormData, validation and form-level onChange keep working.
 * Uncontrolled like a native select: no value/defaultValue means the first option.
 */
export function Select({
  options,
  value,
  defaultValue,
  onChange,
  name,
  required,
  className,
  panelClassName,
  "aria-label": ariaLabel,
}: {
  options: { value: string; label: string }[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  required?: boolean;
  className: string;
  panelClassName?: string;
  "aria-label"?: string;
}) {
  const [own, setOwn] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? own;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const at = Math.max(
    0,
    options.findIndex((o) => o.value === current),
  );
  // The same gliding highlight as Menu, but it follows `active`, so arrows and typing move it like the pointer does
  const hover = useFluidHover(list, { selector: '[role="option"]' });
  const { show: light } = hover;
  useLayoutEffect(() => {
    light(open ? list.current?.querySelectorAll<HTMLElement>('[role="option"]')[active] : null);
  }, [open, active, light]);
  /** Keyboard moves bring the option into view. Scrolls the list alone: scrollIntoView would move the page as well. */
  function move(i: number) {
    setActive(i);
    const box = list.current;
    const el = box?.querySelectorAll<HTMLElement>('[role="option"]')[i];
    if (!box || !el) return;
    const top = el.offsetTop - 4;
    const bottom = el.offsetTop + el.offsetHeight + 4;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }

  function show() {
    setActive(at);
    setOpen(true);
    requestAnimationFrame(() => {
      list.current?.focus();
      move(at);
    });
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function pick(v: string) {
    const el = native.current;
    if (el && el.value !== v) {
      el.value = v;
      el.dispatchEvent(new Event("change", { bubbles: true })); // so a form-level onChange (dirty tracking) sees it
    }
    if (value === undefined) setOwn(v);
    onChange?.(v);
    close();
  }
  function onKeyDown(e: React.KeyboardEvent) {
    const to = (
      { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: options.length - 1 } as Record<string, number>
    )[e.key];
    if (to !== undefined) move(Math.min(options.length - 1, Math.max(0, to)));
    else if (e.key === "Enter" || e.key === " ") {
      if (options[active]) pick(options[active].value);
    } else if (e.key === "Escape") close();
    else if (e.key === "Tab") return setOpen(false);
    else {
      // typeahead: the next option starting with the typed letter
      const k = e.key.toLowerCase();
      if (k.length !== 1) return;
      const after = options.findIndex((o, j) => j > active && o.label.toLowerCase().startsWith(k));
      const j = after >= 0 ? after : options.findIndex((o) => o.label.toLowerCase().startsWith(k));
      if (j < 0) return;
      move(j);
    }
    e.preventDefault();
  }

  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          show();
        }}
        className={cn("flex items-center justify-between gap-2 text-left", className)}
      >
        <span className="truncate">{options[at]?.label}</span>
        <Icon d="chevronDown" size={16} className="menu-chevron shrink-0 text-muted" />
      </button>
      {/* after the button: a wrapping <label> names (and clicks) its first labelable child */}
      <select
        ref={native}
        name={name}
        required={required}
        value={current}
        onChange={() => {}}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <div
        data-open={open || undefined}
        inert={!open}
        className={cn(
          "dd absolute left-0 top-full z-30 mt-1 w-full min-w-max max-sm:w-max max-sm:min-w-0 max-sm:max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface text-sm text-foreground shadow-(--shadow-pop)",
          panelClassName,
        )}
      >
        <div>
          <ul
            ref={list}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-activedescendant={open ? `${id}-${active}` : undefined}
            onKeyDown={onKeyDown}
            className="relative max-h-72 overflow-y-auto p-1 outline-none"
          >
            <FluidHoverHighlight hover={hover} className="rounded-sm" />
            {options.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={o.value === current}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o.value)}
                style={{ "--i": Math.min(i, 8) } as CSSProperties}
                className="dd-item relative flex cursor-pointer items-center justify-between gap-3 rounded-sm px-2.5 py-2 font-medium max-sm:py-2.5"
              >
                {o.label}
                {o.value === current && <Icon d={icons.check} size={14} className="shrink-0" />}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * Tab strip (WAI-ARIA tabs): ←/→/Home/End move between tabs, the selected one is underlined.
 * `fill` spreads tabs across the width (feed header); otherwise they sit left, compact.
 * `segment` is Quartz's segmented control (notifications): a grey track, the selected tab a raised thumb that slides.
 * `pill` has no track (my network): the selected tab is a pressed Quartz toggle, filled with ink, that slides.
 */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  fill,
  segment,
  pill,
}: {
  label: string;
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  fill?: boolean;
  segment?: boolean;
  pill?: boolean;
}) {
  const reduce = useReducedMotion();
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const i = tabs.findIndex((t) => t.id === value);
    const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[
      e.key
    ];
    if (to === undefined) return;
    e.preventDefault();
    const t = tabs[(to + tabs.length) % tabs.length];
    onChange(t.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${t.id}"]`)?.focus();
  }

  const strip = useRef<HTMLDivElement>(null);
  const hover = useFluidHover(strip, { selector: '[role="tab"]', axis: "x", gapClick: false });
  const group = useId(); // scopes the sliding underline to this strip

  if (pill)
    return (
      <LayoutGroup id={group}>
        <div
          ref={strip}
          role="tablist"
          aria-label={label}
          onKeyDown={onKeyDown}
          {...hover.handlers}
          className="relative flex gap-1 max-sm:overflow-x-auto max-sm:[scrollbar-width:none]"
        >
          <FluidHoverHighlight hover={hover} className="rounded-md bg-surface light:bg-surface-hover" />
          {tabs.map((t) => {
            const on = t.id === value;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                data-tab={t.id}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => onChange(t.id)}
                className={`relative flex h-8 max-sm:h-10 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-sm font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${on ? "text-background" : "text-muted hover:text-foreground"}`}
              >
                {on && (
                  <motion.span
                    layoutId="tab-pill"
                    transition={reduce ? { duration: 0 } : spring.moderate}
                    className="absolute inset-0 rounded-md bg-foreground"
                  />
                )}
                <span className="relative">{t.label}</span>
                {t.count !== undefined && <span className="relative text-xs tabular-nums opacity-60">{t.count}</span>}
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    );

  if (segment)
    return (
      <LayoutGroup id={group}>
        <div
          ref={strip}
          role="tablist"
          aria-label={label}
          onKeyDown={onKeyDown}
          {...hover.handlers}
          className="relative inline-flex gap-0.5 rounded-md bg-surface p-0.5 light:bg-surface-hover"
        >
          <FluidHoverHighlight hover={hover} className="rounded-sm bg-surface-hover/60 light:bg-background/60" />
          {tabs.map((t) => {
            const on = t.id === value;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                data-tab={t.id}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => onChange(t.id)}
                className={`relative flex h-7 max-sm:h-9 items-center gap-1.5 rounded-sm px-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${on ? "text-foreground" : "text-muted hover:text-foreground"}`}
              >
                {on && (
                  <motion.span
                    layoutId="tab-segment"
                    transition={reduce ? { duration: 0 } : spring.moderate}
                    className="absolute inset-0 rounded-sm bg-surface-hover shadow-(--elev-thumb) light:bg-surface"
                  />
                )}
                <span className="relative">{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={`relative flex h-[18px] min-w-[18px] items-center justify-center rounded-sm px-1.5 text-xs tabular-nums transition-colors ${on ? "bg-foreground text-background" : "bg-border text-muted"}`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    );

  return (
    <LayoutGroup id={group}>
      <div
        ref={strip}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        {...hover.handlers}
        className={
          fill ? "relative flex h-14 max-sm:overflow-x-auto" : "relative flex h-10 px-2 max-sm:overflow-x-auto"
        }
      >
        <FluidHoverHighlight hover={hover} className={fill ? "bg-surface" : "rounded-md bg-surface"} />
        {tabs.map((t) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={`relative flex items-center justify-center text-sm transition-colors outline-none hover:text-foreground focus-visible:bg-surface ${fill ? "flex-1" : "px-3"} font-medium ${on ? "text-foreground" : "text-muted"}`}
            >
              <TabLabel on={on}>
                {t.label}
                {t.count !== undefined && (
                  <span className="rounded-sm bg-surface-hover px-1.5 text-xs tabular-nums text-muted">{t.count}</span>
                )}
              </TabLabel>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

/** The label and its underline, shared by button tabs and link tabs (profile) so they look the same. The underline slides between tabs of one strip. */
export function TabLabel({ on, children }: { on: boolean; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative flex h-full items-center gap-1.5">
      {children}
      {on && (
        <motion.span
          layoutId="tab-underline"
          transition={reduce ? { duration: 0 } : spring.moderate}
          className="absolute inset-x-0 bottom-0 h-0.5 bg-link"
        />
      )}
    </span>
  );
}

/** On/off switch (settings pages). The visible track is small; the ::after area makes the tap target 40px for touch. */
export function Switch({
  on,
  labelledBy,
  describedBy,
  onChange,
}: {
  on: boolean;
  labelledBy: string;
  describedBy?: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={() => onChange(!on)}
      className={`group relative mt-0.5 inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-[background-color,border-color] duration-200 ease-(--ease-out) outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${on ? "border-foreground bg-foreground" : "border-foreground/50 bg-background hover:border-foreground"}`}
    >
      <span
        className={`size-[18px] rounded-full transition-[translate,scale,background-color] duration-200 ease-(--ease-out) motion-safe:group-active:scale-90 motion-reduce:transition-none ${on ? "translate-x-[18px] bg-background" : "translate-x-0.5 bg-foreground/80"}`}
      />
    </button>
  );
}

/** Keep a view's state in the address bar without adding history entries (Back still leaves the page). */
export function setParam(key: string, value: string | null) {
  const u = new URL(location.href);
  if (value) u.searchParams.set(key, value);
  else u.searchParams.delete(key);
  history.replaceState(history.state, "", u.pathname + u.search);
}

/** Back through history when there is some, otherwise to `fallback` (a shared link opened in a new tab). */
export function BackButton({
  fallback = "/dashboard",
  label = "Back",
  beforeLeave,
}: {
  fallback?: string;
  label?: string;
  beforeLeave?: () => Promise<boolean>;
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        if (beforeLeave && !(await beforeLeave())) return;
        if (history.length > 1) router.back();
        else router.push(fallback);
      }}
      className={backBtn}
    >
      <Icon d={icons.back} size={18} />
    </button>
  );
}

/** Text clamped to `lines` with a "…more" toggle, shown only when it actually overflows (LinkedIn "see more"). */
export function Clamp({ lines = 5, className, children }: { lines?: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const el = ref.current;
    // Line-box rounding makes scrollHeight a few px taller even when nothing is hidden: count only half a line or more
    if (el && !open) setOver(el.scrollHeight - el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) / 2);
  }, [children, open]);

  const clamp: CSSProperties | undefined = open
    ? undefined
    : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" };
  return (
    <>
      <div ref={ref} className={className} style={clamp}>
        {children}
      </div>
      {over && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          // Phones: an invisible 44px-tall hit area around the short label
          className="mt-0.5 text-sm font-medium text-muted hover:text-foreground hover:underline max-sm:relative max-sm:before:absolute max-sm:before:-inset-x-2 max-sm:before:-inset-y-3"
        >
          …more
        </button>
      )}
    </>
  );
}

/**
 * A count that rolls up when it grows and down when it shrinks, like X's like and repost counters. Still on first
 * render (a server-rendered number never animates in). Zero shows nothing by default, but the component stays
 * mounted, so the first like still rolls in.
 */
export function Count({ n, zero = false, className }: { n: number; zero?: boolean; className?: string }) {
  const [seen, setSeen] = useState({ n, dir: 0 });
  // Derive the direction during render (React's "adjust state when a prop changes"), so the new digits mount already animating
  if (seen.n !== n) setSeen({ n, dir: n > seen.n ? 1 : -1 });
  if (n === 0 && !zero) return null;
  return (
    <span className={cn("inline-flex overflow-hidden tabular-nums", className)}>
      <span key={n} className={seen.dir > 0 ? "count-up" : seen.dir < 0 ? "count-down" : undefined}>
        {fmt(n)}
      </span>
    </span>
  );
}

const Arriving = createContext(false);

/** Wrap a live list: rows that mount after it did (pushed in realtime, or a switched tab) can rise in with
 *  useArrival; the first paint stays still, so a server-rendered page never animates in. */
export function Arrivals({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the point is to flip after the first commit
  useEffect(() => setOn(true), []);
  return <Arriving value={on}>{children}</Arriving>;
}

/** "enter-up" for a row that mounted inside <Arrivals> after the list itself, else "". Fixed at mount. */
export function useArrival() {
  const on = useContext(Arriving);
  const [late] = useState(on);
  return late ? "enter-up" : "";
}

/** Warn before a full page unload (refresh, close tab) while a form has unsaved changes. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

/** Ask before leaving a dirty form through an in-app link or button. */
export const leaveIfClean = (dirty: boolean) =>
  dirty
    ? ask({ title: "Discard changes?", body: "Your edits haven't been saved.", confirm: "Discard", danger: true })
    : Promise.resolve(true);

const noSubscribe = () => () => {};
/** A value only the browser knows (time zone, storage): `server` during SSR and hydration, then `get()`. */
export function useClientValue<T>(get: () => T, server: T) {
  return useSyncExternalStore(noSubscribe, get, () => server);
}

/** Re-render every half minute so "now", "4m" and time-based groups stay true while a page sits open. One clock for the tab. */
export function useTick() {
  useAgoTick();
}

/** Scroll to top, instantly when the visitor prefers reduced motion. */
export function scrollToTop(top = 0) {
  window.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
