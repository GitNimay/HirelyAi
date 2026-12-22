import Link from "@/components/link";
import type { Summary, Viewer } from "@/lib/profile";
import { FluidList } from "@/lib/fluid-hover";
import { Avatar, CompanyLogo, fmt } from "./ui";

/** The feed identity card, on the right: cover, photo, name, headline, current company, then network counts. */
export function ProfileCard({ me, summary: s }: { me: Viewer; summary: Summary }) {
  const href = `/in/${me.handle}`;
  return (
    <section aria-label="Your profile" className="overflow-hidden border border-border bg-background light:bg-surface">
      <Link
        href={href}
        className="block outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className={`h-16 ${s.coverUrl ? "" : "cover-hatch"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- auth-gated R2 media, served by /api/media */}
          {s.coverUrl && <img src={s.coverUrl} alt="" className="size-full object-cover" />}
        </div>
        <div className="px-4">
          <div className="-mt-8 w-fit rounded-full border-[3px] border-background bg-background light:border-surface light:bg-surface">
            <Avatar name={me.name} src={me.imageUrl} size={64} />
          </div>
          <h2 className="mt-3 truncate text-base font-semibold leading-snug tracking-tight hover:underline">
            {me.name}
          </h2>
          {s.headline && <p className="mt-0.5 truncate text-sm text-muted">{s.headline}</p>}
        </div>
      </Link>

      <div className="px-4 pb-4">{s.company && <CompanyRow company={s.company} />}</div>

      <FluidList axis="x" selector="[data-stat]" className="flex border-t border-border">
        {(
          [
            ["Connections", s.connections, "/dashboard/network?tab=connections"],
            ["Followers", s.followers, `${href}/followers`],
          ] as const
        ).map(([label, n, to]) => (
          <li key={label} className="flex-1 border-border not-last:border-r">
            <Link
              href={to}
              data-stat
              className="relative block px-4 py-3 outline-none focus-visible:bg-surface light:focus-visible:bg-surface-hover"
            >
              <span className="block text-base font-semibold tabular-nums">{fmt(n)}</span>
              <span className="block text-xs text-muted">{label}</span>
            </Link>
          </li>
        ))}
      </FluidList>
    </section>
  );
}

function CompanyRow({ company: c }: { company: NonNullable<Summary["company"]> }) {
  const body = (
    <>
      <CompanyLogo name={c.name} src={c.logoUrl} size={20} round />
      <span className="min-w-0 truncate">{c.name}</span>
    </>
  );
  const cls = "mt-3 flex w-fit max-w-full items-center gap-2 text-sm font-medium";
  return c.slug ? (
    <Link
      href={`/company/${c.slug}`}
      className={`${cls} rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {body}
    </Link>
  ) : (
    <p className={cls}>{body}</p>
  );
}
