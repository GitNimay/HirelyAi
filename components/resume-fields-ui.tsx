"use client";

import type { ReactNode } from "react";
import { STATUSES, type Status } from "@/lib/resume-fields";

export const input =
  "h-10 w-full rounded-md border bg-transparent px-3 text-base font-medium text-foreground shadow-(--elev-control) placeholder:text-muted outline-none transition-colors duration-150 focus:border-ring disabled:opacity-50 sm:text-sm";

/** One labelled control. `bad` outlines it and says why. */
export function F({
  label,
  hint,
  bad,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  bad?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="flex items-baseline justify-between gap-2 text-sm font-medium">
        <span className="shrink-0">{label}</span>
        {bad ? (
          <span className="text-xs font-normal text-danger">Required</span>
        ) : (
          hint && <span className="text-right text-xs font-normal text-muted">{hint}</span>
        )}
      </span>
      {children}
    </label>
  );
}

/** Student / Fresher / Working professional as a segmented control. */
export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Current status"
      className="grid grid-cols-3 gap-1 rounded-md border border-border p-1"
    >
      {(Object.keys(STATUSES) as Status[]).map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          onClick={() => onChange(s)}
          className={`min-h-10 rounded-sm px-1.5 py-1 text-sm transition-colors duration-150 sm:h-8 sm:min-h-0 sm:px-0 sm:py-0 outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === s ? "bg-foreground font-medium text-background" : "text-muted hover:bg-surface-hover hover:text-foreground"}`}
        >
          {STATUSES[s]}
        </button>
      ))}
    </div>
  );
}
