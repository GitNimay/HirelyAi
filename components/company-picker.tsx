"use client";

import { useEffect, useId, useState } from "react";
import { findCompanies } from "@/app/company/actions";
import type { CompanyCard } from "@/lib/companies";
import { FluidList } from "@/lib/fluid-hover";
import { CompanyLogo } from "./ui";

/**
 * A company text field with page suggestions (LinkedIn's experience typeahead). Typing frees the link; picking a page
 * links it (its logo shows on the profile). Anything without a page stays plain text with a grey logo.
 */
export function CompanyPicker({
  value,
  companyId,
  logoUrl,
  onChange,
  invalid,
}: {
  value: string;
  companyId?: string;
  logoUrl?: string | null;
  onChange: (company: string, companyId?: string, logoUrl?: string | null) => void;
  invalid?: boolean;
}) {
  const [hits, setHits] = useState<CompanyCard[]>([]);
  const [open, setOpen] = useState(false);
  const listId = useId();

  useEffect(() => {
    if (!open || value.trim().length < 2) return;
    const t = setTimeout(() => findCompanies(value).then(setHits, () => {}), 200);
    return () => clearTimeout(t);
  }, [value, open]);

  const shown = open && value.trim().length >= 2 ? hits : [];
  return (
    <div className="relative">
      <div
        className={`flex h-10 items-center gap-2 rounded-md border px-2 shadow-(--elev-control) transition-[border-color,box-shadow] focus-within:border-ring ${invalid ? "border-danger" : "border-line-control hover:border-line-control-hover"}`}
      >
        <CompanyLogo name={value || "?"} src={companyId ? logoUrl : null} size={24} />
        <input
          value={value}
          onChange={(e) => (onChange(e.target.value), setOpen(true))}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          maxLength={100}
          role="combobox"
          aria-controls={listId}
          aria-expanded={shown.length > 0}
          aria-autocomplete="list"
          placeholder="Search or type a company"
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted max-sm:text-base"
        />
        {companyId && <span className="shrink-0 text-xs text-success">Linked</span>}
      </div>
      {shown.length > 0 && (
        <FluidList
          id={listId}
          role="listbox"
          selector="[data-option]"
          className="absolute inset-x-0 top-11 z-20 max-h-64 overflow-auto rounded-xl border border-border bg-background py-1 shadow-(--shadow-pop)"
        >
          {shown.map((h) => (
            <li key={h.id} role="option" aria-selected={h.id === companyId}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (onChange(h.name, h.id, h.logoUrl), setOpen(false))}
                data-option
                className="relative flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none focus-visible:bg-surface-hover"
              >
                <CompanyLogo name={h.name} src={h.logoUrl} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.name}</span>
                  {h.industry && <span className="block truncate text-xs text-muted">{h.industry}</span>}
                </span>
              </button>
            </li>
          ))}
        </FluidList>
      )}
    </div>
  );
}
