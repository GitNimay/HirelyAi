import { btnLg, btnOutline, btnPrimary } from "@/components/ui";

/* Landing page building blocks. The page is a stack of rounded panels on the page colour, 8px apart
   (after superlogical.com's Rex page). Every section imports its type and buttons from here so they stay in step. */

/** Content column inside a panel: same left edge as the header logo at every width. The page itself is capped (index.tsx), so panels never outgrow it. */
export const wrap = "w-full px-[clamp(20px,5vw,72px)]";
/** One rounded panel. Sections set their own vertical padding (usually `pad`). */
export const panel = "overflow-hidden rounded-[clamp(14px,1.1vw,20px)] bg-surface";
/** Vertical rhythm inside a panel */
export const pad = "py-[clamp(40px,5vw,80px)]";

/* Type follows the --fs-* tokens in globals.css. Hierarchy comes from size and tight tracking, never weight:
   400 by default, 300 for nav and footer links, 500 only on buttons. */
/** Section title (large) */
export const h2 = "text-(length:--fs-h2) leading-[1.15] font-normal tracking-[-0.02em] text-balance";
/** Intro paragraph / small section title: wrap the lead sentence in <b className={strong}> */
export const lede = "text-(length:--fs-body-lg) leading-[1.3] tracking-[-0.01em] text-muted text-pretty";
export const strong = "font-normal text-foreground";
/** Section body copy */
export const body = "text-(length:--fs-body) leading-[1.35] tracking-[-0.01em]";
/** Small feature card (icon, title, two lines) */
export const featTitle = "text-(length:--fs-small) leading-[1.43] font-normal tracking-[-0.005em] text-foreground";
export const featBody = "text-(length:--fs-small) leading-[1.43] tracking-[-0.005em] text-muted text-pretty";
/** Captions and small print */
export const caption = "text-(length:--fs-caption) leading-[1.7] tracking-[-0.003em]";
/** Nav links: 300 at rest */
export const navText = "text-(length:--fs-nav) leading-[1.45] font-light tracking-[-0.015em]";

/** The landing buttons are the app's own (textured, rounded-lg) at its large size, one size everywhere on the page. */
export const pillPrimary = `${btnPrimary} ${btnLg}`;
export const pillSecondary = `${btnOutline} ${btnLg}`;
/** Line icons (lucide-react): thin like the reference */
export const iconProps = { strokeWidth: 1.25, "aria-hidden": true } as const;
