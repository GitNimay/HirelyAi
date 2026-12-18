/** Quartz text field: 6px corners, the control edge (stronger than a row line) one pixel above the page, a darker edge
 *  on hover, and the focus color with a soft halo (globals.css) on focus. */
export const field =
  "h-10 w-full rounded-md border border-line-control bg-transparent px-3 text-base font-medium text-foreground shadow-(--elev-control) placeholder:text-muted outline-none hover:border-line-control-hover focus:border-ring sm:text-sm";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">
        {label}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </span>
      {children}
    </label>
  );
}

/** Shared by the post form and the applicant page so neither of those chunks imports the other. */
export function FormSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 border-b border-border px-4 py-6">
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        {hint && (
          <p className="mt-0.5 text-sm text-muted" suppressHydrationWarning>
            {hint}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}
