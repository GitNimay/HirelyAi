import { Icon, icons } from "@/components/ui";
import { Line, Loading, PersonRowSkeleton, Skeleton, times } from "@/components/skeleton";

const heading = (w: string) => (
  <div className="flex min-h-14 items-end px-4 pb-2 pt-6">
    <Line className="text-sm" w={w} />
  </div>
);

/** components/network.tsx, Grow tab: counts, search, invitations, people you may know. */
export default function NetworkLoading() {
  return (
    <>
      <header className="flex items-start justify-between gap-4 px-4 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-medium tracking-tight">My Network</h1>
          <Line className="mt-0.5 text-sm" w="55%" />
          <Skeleton className="mt-3 h-3 w-56 max-w-[70%]" />
        </div>
        <Skeleton className="mt-0.5 h-8 w-24 rounded-full" />
      </header>
      <div className="sticky top-14 z-10 flex gap-1 border-b border-border bg-background/80 px-4 py-3 backdrop-blur sm:top-0">
        <span className="flex h-8 items-center rounded-full bg-foreground px-3.5 text-sm font-medium text-background max-sm:h-10">
          Grow
        </span>
        {["Connections", "Invitations"].map((t) => (
          <span key={t} className="flex h-8 items-center px-3.5 text-sm font-medium text-muted max-sm:h-10">
            {t}
          </span>
        ))}
      </div>
      <div className="px-4 pt-4">
        <div className="flex h-10 items-center gap-2 rounded-lg border border-transparent bg-surface px-3 text-sm text-muted light:border-border">
          <Icon d={icons.search} size={16} />
          Search people by name or headline
        </div>
      </div>
      <Loading label="Loading your network…">
        <section className="pb-2">
          {heading("22%")}
          {times(2, (i) => (
            <PersonRowSkeleton key={i} i={i} />
          ))}
        </section>
        <section>
          {heading("36%")}
          <div className="grid grid-cols-2 gap-2 px-4 sm:grid-cols-3">
            {times(6, (i) => (
              <div key={i} className="flex flex-col items-center rounded-lg bg-surface px-3 pb-3 pt-5">
                <Skeleton className="size-16 rounded-full" />
                <Line className="mt-3 w-full justify-center text-sm" w="60%" />
                <Line className="mt-1 w-full justify-center text-sm" w="80%" />
                <Skeleton className="mt-6 h-8 w-full rounded-lg max-sm:h-10" />
              </div>
            ))}
          </div>
        </section>
      </Loading>
    </>
  );
}
