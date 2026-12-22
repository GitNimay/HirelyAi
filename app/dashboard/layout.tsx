import { auth } from "@clerk/nextjs/server";
import { waitUntil } from "cloudflare:workers";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { AccountMenu } from "@/components/account-menu";
import { Logo } from "@/components/hero-logo";
import { Nav } from "@/components/nav";
import { PhoneChrome } from "@/components/phone-chrome";
import { PostButton } from "@/components/post-button";
import { Prefetch } from "@/components/prefetch";
import { QuickNotifications } from "@/components/notifications";
import { ProfileCard } from "@/components/profile-card";
import { TourLoader } from "@/components/tour-loader";
import { getSummary, seenTour, signedIn } from "@/lib/profile";
import { latestNotifications, unseenCount } from "@/lib/notifications";
import { suggest } from "@/lib/suggestions";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const { userId } = await auth.protect();
  // Name and photo come from D1 (editable on the profile), not Clerk
  const [session, unseen, summary, latest, toured] = await Promise.all([
    signedIn(),
    unseenCount(userId),
    getSummary(userId),
    latestNotifications(userId),
    seenTour(userId, "welcome"),
  ]);
  const me = session?.me;
  // New members set up their profile first
  if (me && !me.onboarded) redirect("/onboarding");
  // They're here: maybe a tip (first post, a few connections...). After the response, rationed, in-app only.
  waitUntil(suggest(userId).catch((e) => console.error("suggest failed", e)));
  const name = me?.name ?? "You";
  const email = session?.account.email ?? "";

  return (
    <>
      {/* Phone app bar (X-style): your avatar opens the account menu, the mark sits centred. It slides away while
          you read and returns on the first scroll up (PhoneChrome). No hairline: the page header below closes the block. */}
      <header className="app-bar sticky top-0 z-20 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center bg-background px-4 sm:hidden">
        <AccountMenu compact name={name} email={email} imageUrl={me?.imageUrl} />
        <Link
          href="/dashboard"
          aria-label="Hirely AI home"
          className="flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo size={22} faint={false} />
        </Link>
      </header>
      <PhoneChrome />
      <Prefetch />
      <div className="mx-auto flex w-full max-w-[1200px] flex-1 justify-center">
        <a
          href="#main"
          className="sr-only rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
        >
          Skip to content
        </a>
        {/* Vertical navbar */}
        <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border px-3 py-4 sm:flex sm:w-[72px] xl:w-[240px]">
          <Link href="/dashboard" className="mb-6 flex h-10 items-center justify-center gap-2.5 px-3 xl:justify-start">
            <Logo size={20} faint={false} />
            <span className="hidden text-base font-semibold tracking-tight xl:inline">Hirely AI</span>
          </Link>
          <Nav unseen={unseen} me={me?.handle ?? ""} />
          <div className="mt-auto space-y-3">
            <PostButton viewer={{ id: userId, name, imageUrl: me?.imageUrl }} />
            <AccountMenu name={name} email={email} imageUrl={me?.imageUrl} />
          </div>
        </aside>
        {/* Phone: bottom tab bar (the aside is hidden) */}
        <div className="sm:hidden">
          <Nav unseen={unseen} me={me?.handle ?? ""} />
          {/* Compose lives in the thumb zone, above the tab bar */}
          <PostButton fab viewer={{ id: userId, name, imageUrl: me?.imageUrl }} />
        </div>

        {children}

        {/* Right rail: your profile summary, on every dashboard screen (wide screens only) */}
        {me && summary && (
          <aside className="sticky top-0 hidden h-screen w-[320px] shrink-0 space-y-4 overflow-y-auto px-5 py-4 lg:block">
            <ProfileCard me={me} summary={summary} />
            <QuickNotifications initial={latest} />
          </aside>
        )}
      </div>
      {/* First visit after onboarding: the tour chunk loads only until this member finishes or skips it */}
      {!toured && <TourLoader />}
    </>
  );
}
