import Link from "next/link";
import { LogoMark } from "@/components/hero-logo";
import { pillPrimary, wrap } from "./ui";

const focus = "rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const navLink = `${focus} text-[14px] leading-5 tracking-[-0.01em] text-muted transition-colors duration-150 hover:text-foreground`;

/* Sticky top bar, sized like the app's own (h-14, 14px links) with the page's one button size. px-2 + wrap puts the brand on the
   same edge as the content inside the panels below. */
export function Header({ cta, signedIn }: { cta: { href: string; label: string }; signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-40 bg-background px-2">
      <div className={`${wrap} flex h-14 items-center justify-between gap-6`}>
        <Link
          href="/"
          className={`${focus} flex items-center gap-2 text-[15px] leading-5 font-medium tracking-[-0.02em]`}
        >
          {/* The text names the link, so the mark stays decorative */}
          <LogoMark size={20} padded={false} still />
          Hirely AI
        </Link>
        <nav aria-label="Main" className="flex items-center gap-5">
          {!signedIn && (
            <Link href="/sign-in" className={navLink}>
              Sign in
            </Link>
          )}
          <Link href={cta.href} className={pillPrimary}>
            {cta.label}
          </Link>
        </nav>
      </div>
    </header>
  );
}
