/* Shared dashboard primitives. No "use client" so server pages can import navItems. */
import {
  ArrowUp,
  At,
  BadgeCheck,
  Banknote,
  Bell,
  Bin,
  Bookmark,
  Briefcase,
  Building,
  Calendar,
  Camera,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  DiamondAlert,
  Download,
  FileIcon,
  FileText,
  GraduationCap,
  Heart,
  Home,
  ImageIcon,
  Lightbulb,
  LinkIcon,
  Lock,
  LogOut,
  MapPin,
  Maximize,
  Message,
  Mic,
  MicOff,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  Pause,
  PenLine,
  Play,
  Plus,
  Repeat,
  Search,
  Send,
  Settings,
  Sun,
  TriangleAlert,
  Upload,
  User,
  UserPlus,
  Users,
  Video,
  Volume,
  VolumeX,
  X,
} from "@keyline-icons/react";

const set = {
  home: Home,
  network: Users,
  jobs: Briefcase,
  notifications: Bell,
  settings: User,
  like: Heart,
  comment: Message,
  repost: Repeat,
  share: Send,
  photo: ImageIcon,
  video: Video,
  article: FileText,
  more: MoreHorizontal,
  search: Search,
  connect: UserPlus,
  logout: LogOut,
  close: X,
  edit: PenLine,
  clock: Clock,
  check: Check,
  at: At,
  bulb: Lightbulb,
  bookmark: Bookmark,
  pin: MapPin,
  back: ChevronLeft,
  plus: Plus,
  file: FileIcon,
  trash: Bin,
  company: Building,
  verified: BadgeCheck,
  gear: Settings,
  sun: Sun,
  moon: Moon,
  laptop: Monitor,
  mic: Mic,
  upload: Upload,
  download: Download,
  link: LinkIcon,
  calendar: Calendar,
  pay: Banknote,
  level: ChartColumn,
  play: Play,
  pause: Pause,
  volume: Volume,
  muted: VolumeX,
  expand: Maximize,
  chevronUp: ChevronUp,
  chevronDown: ChevronDown,
  arrowUp: ArrowUp,
  chevronRight: ChevronRight,
  copy: Copy,
  micOff: MicOff,
  lock: Lock,
  alert: TriangleAlert,
  diamondAlert: DiamondAlert,
  minus: Minus,
  camera: Camera,
  cap: GraduationCap,
};

/** An icon's name in the set. A string, so server components can hand one to client components. */
export type IconDef = keyof typeof set;

/** `icons.home` is "home": call sites keep reading `<Icon d={icons.home} />`. */
export const icons = Object.fromEntries(Object.keys(set).map((k) => [k, k])) as { [K in IconDef]: K };

// A quick ease-out, a press that sinks, icons thicken on hover. Focus uses the global :focus-visible outline.
// On phones the 32px height grows to a 40px tap target (max-sm: is phone-only, so desktop is unchanged).
export const btn =
  "inline-flex h-8 max-sm:h-10 shrink-0 select-none items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-[background-color,color,box-shadow,transform,scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:duration-75 motion-safe:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:transition-[stroke-width] [&_svg]:duration-100 hover:[&_svg]:stroke-[2.25]";
// Texture look (cult-ui texture-button), see tx-* in globals.css. Ghost stays flat for toolbar/icon actions.
export const btnPrimary = `${btn} tx-primary`;
export const btnOutline = `${btn} tx-secondary`;
export const btnGhost = `${btn} text-muted hover:bg-surface-hover hover:text-foreground active:bg-surface`;
export const btnDanger = `${btn} tx-danger`;
/** Phones: a header's labelled outline action ("+ Post a job") folds to a quiet round 40px icon button, flush with
 *  the header's edge. Pair with a label wrapped in `<span className="max-sm:sr-only">`. Wider screens are untouched. */
export const phoneIconAction =
  "max-sm:-mr-2.5 max-sm:size-10 max-sm:rounded-full max-sm:px-0 max-sm:bg-none! max-sm:shadow-none! max-sm:hover:bg-surface-hover max-sm:[&_svg]:size-5";
/** Phones: an inline action beside content (Follow, Connect, Accept, Edit profile) is a quiet 36px pill, like the
 *  Follow pills in X and Threads, with an invisible hit area that keeps the tap target at 44px. Merge with `cn()` so it
 *  wins over `btn`'s phone height. Wider screens are untouched. */
export const phoneCompact =
  "max-sm:relative max-sm:h-9 max-sm:rounded-full max-sm:px-4 max-sm:before:absolute max-sm:before:-inset-y-1 max-sm:before:inset-x-0 max-sm:before:content-['']";
/** Form controls are 40px (Geist medium); toolbar and inline buttons stay 32px on desktop (`btn`, 40px on phones). */
export const btnLg = "h-10 px-4";
/** Icon-only back button in sticky page headers: 32px target, optically aligned to the header's padding. */
export const backBtn =
  "-ml-1.5 max-sm:-ml-2.5 flex size-8 max-sm:size-10 shrink-0 items-center justify-center rounded-md text-muted outline-none transition-[background-color,color,transform,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-surface hover:text-foreground motion-safe:active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-ring [&_svg]:transition-[stroke-width] hover:[&_svg]:stroke-[2.25]";
/** One row in a dropdown menu (see Menu in kit.tsx). */
// No hover fill: Menu's fluid highlight slides under the rows (hence `relative`, to paint above it)
export const menuItem =
  "dd-item relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 max-sm:py-2.5 text-left outline-none";

// Fixed locale, so the server's render and the browser's hydration agree on the separator
const grouped = new Intl.NumberFormat("en-US");
/** A count with thousands separators, as LinkedIn and X print them: 18,234. */
export const fmt = (n: number) => grouped.format(n);

/** Compact relative time: now, 5m, 3h, 2d, then a date. */
export function ago(ms: number) {
  const m = (Date.now() - ms) / 60_000;
  if (m < 1) return "now";
  if (m < 60) return `${Math.floor(m)}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h`;
  if (m < 10080) return `${Math.floor(m / 1440)}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function Icon({ d, size = 20, className }: { d: IconDef; size?: number; className?: string }) {
  const C = set[d];
  return <C size={size} strokeWidth={1.75} className={className} />;
}

export const navItems = [
  { slug: "", label: "Home", icon: icons.home },
  { slug: "network", label: "My Network", icon: icons.network },
  { slug: "jobs", label: "Jobs", icon: icons.jobs },
  { slug: "companies", label: "Companies", icon: icons.company },
  { slug: "notifications", label: "Notifications", icon: icons.notifications },
  { slug: "me", label: "Me", icon: icons.settings }, // links to /in/<your handle>, see Nav
];

/** Image when we have one (Clerk avatar), initials otherwise. `loading` defaults to lazy; above-the-fold heroes pass "eager". */
export function Avatar({
  name,
  src,
  size = 40,
  loading = "lazy",
}: {
  name: string;
  src?: string;
  size?: number;
  loading?: "eager" | "lazy";
}) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- remote Clerk avatar, no loader config needed
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading={loading}
      decoding="async"
      // a soft disc while the photo loads, so the row doesn't show a hole
      className="img-outline shrink-0 rounded-full bg-surface-hover object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-surface-hover text-xs font-medium text-muted"
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

/** A company's square logo, or its initial on a grey tile when it has no page or no logo (LinkedIn's placeholder). */
export function CompanyLogo({
  name,
  src,
  size = 48,
  round,
  loading = "lazy",
}: {
  name: string;
  src?: string | null;
  size?: number;
  round?: boolean;
  /** Above-the-fold heroes (a company page logo) pass "eager". */
  loading?: "eager" | "lazy";
}) {
  const shape = round ? "rounded-full" : "rounded-md";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- auth-gated R2 media, served by /api/media
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading={loading}
      decoding="async"
      className={`shrink-0 ${shape} border border-border bg-background object-cover`}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className={`flex shrink-0 items-center justify-center ${shape} border border-border bg-surface font-medium text-muted`}
      style={{ width: size, height: size, fontSize: size / 2.6 }}
    >
      {name.trim()[0]?.toUpperCase() ?? "?"}
    </span>
  );
}
