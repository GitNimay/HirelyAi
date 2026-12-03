export const field =
  "h-10 w-full rounded-md border border-border bg-transparent px-3 text-base text-foreground placeholder:text-muted outline-none focus:border-ring sm:text-sm";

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
