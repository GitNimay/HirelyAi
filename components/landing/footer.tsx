import Link from "next/link";
import { DemoButton } from "@/components/demo-button";
import { LogoMark } from "@/components/hero-logo";
import { MadeBy } from "@/components/made-by";
import { LEGAL_EMAIL } from "@/components/public-shell";
import { ThemePicker } from "@/components/theme-picker";
import { pillPrimary, pillSecondary, wrap } from "./ui";

const social = [
  {
    label: "X (Twitter)",
    href: "https://x.com/kulkarni_nimesh",
    d: "M18.9 2H22l-7.6 8.7L23 22h-6.8l-5.3-6.9L4.8 22H1.7l8.1-9.3L1.5 2h6.9l4.8 6.3L18.9 2Zm-1.2 18h1.7L7.4 3.9H5.6L17.7 20Z",
  },
  {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/nimesh-kulkarni-526401266/",
    d: "M20.4 2H3.6C2.7 2 2 2.7 2 3.6v16.8c0 .9.7 1.6 1.6 1.6h16.8c.9 0 1.6-.7 1.6-1.6V3.6c0-.9-.7-1.6-1.6-1.6ZM8 19H5V9.5h3V19ZM6.5 8.2a1.7 1.7 0 1 1 0-3.5 1.7 1.7 0 0 1 0 3.5ZM19 19h-3v-4.6c0-1.1 0-2.5-1.5-2.5S12.7 13 12.7 14.3V19h-3V9.5h2.8v1.3c.4-.8 1.4-1.6 2.9-1.6 3.1 0 3.6 2 3.6 4.6V19Z",
  },
];

const link =
  "rounded-sm transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/* Closing CTA on the page background, then the footer bar. px-2 + wrap keeps both on the panels' content edge. */
export function Footer({ cta }: { cta: { href: string; label: string } }) {
  return (
    <footer className="px-2">
      <div
        className={`${wrap} flex flex-col gap-7 py-[clamp(56px,7vw,104px)] md:flex-row md:items-center md:justify-between`}
      >
        <div className="flex items-center gap-[clamp(16px,2vw,24px)]">
          <img
            src="/landing/app-icon.webp"
            width={64}
            height={64}
            alt=""
            className="size-14 shrink-0 rounded-[16px] md:size-16"
          />
          <h2 className="text-(length:--fs-display) leading-[1.1] font-normal tracking-[-0.035em] text-balance">
            Start hiring on signal
          </h2>
        </div>
        <div className="flex gap-2.5 *:min-w-32">
          <DemoButton className={pillSecondary} />
          <Link href={cta.href} className={pillPrimary}>
            {cta.label}
          </Link>
        </div>
      </div>

      <div
        className={`${wrap} flex flex-col gap-4 pb-[clamp(28px,3.5vw,44px)] text-(length:--fs-small) leading-[1.45] font-light tracking-[-0.005em] text-muted sm:flex-row sm:items-center sm:justify-between`}
      >
        <Link href="/" className={`${link} flex items-center gap-2 font-normal tracking-[-0.027em] text-foreground`}>
          <LogoMark size={18} padded={false} still />
          Hirely AI
        </Link>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2.5 sm:justify-end">
          <Link href="/changelog" className={link}>
            Changelog
          </Link>
          <Link href="/status" className={link}>
            Status
          </Link>
          <Link href="/privacy" className={link}>
            Privacy
          </Link>
          <Link href="/terms" className={link}>
            Terms
          </Link>
          <a href={`mailto:${LEGAL_EMAIL}`} className={link}>
            {LEGAL_EMAIL}
          </a>
          <span className="-mx-1.5 flex items-center gap-1">
            {social.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={s.label}
                className={`${link} p-1.5`}
              >
                <svg viewBox="0 0 24 24" width={15} height={15} fill="currentColor" aria-hidden>
                  <path d={s.d} />
                </svg>
              </a>
            ))}
          </span>
          <ThemePicker />
          <span>© 2026</span>
          <MadeBy size="" />
        </nav>
      </div>
    </footer>
  );
}
