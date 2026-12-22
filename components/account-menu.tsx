"use client";

import { SignOutButton } from "@clerk/nextjs";
import Link from "@/components/link";
import { useState } from "react";
import { maskEmail } from "@/lib/profile-fields";
import { Menu } from "./kit";
import { Avatar, Icon, icons, menuItem, type IconDef } from "./ui";

const gear = icons.gear;

export type Theme = "light" | "dark" | "system";
/** Shared by every theme UI (account menu, landing picker), labels included, so the pickers can't drift.
    The account menu shows them as icons (label = tooltip), the landing picker as rows. */
export const themeOptions: { value: Theme; label: string; icon: IconDef }[] = [
  { value: "light", label: "Light", icon: icons.sun },
  { value: "dark", label: "Dark", icon: icons.moon },
  { value: "system", label: "System", icon: icons.laptop },
];

// Remembered in a cookie so the server renders <html data-theme> right away, with no flash of the other theme
export function applyTheme(t: Theme) {
  document.cookie = `theme=${t}; path=/; max-age=31536000; samesite=lax`;
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

/** One-click light/dark flip for public pages. Icons swap via CSS, so no state and no hydration mismatch. */
export function ThemeToggle({
  className = "flex items-center px-4 text-muted transition-colors hover:text-foreground",
}: {
  className?: string;
}) {
  const flip = () => {
    const cur =
      document.documentElement.dataset.theme ??
      (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    applyTheme(cur === "light" ? "dark" : "light");
  };
  return (
    <button
      type="button"
      onClick={flip}
      aria-label="Toggle light and dark mode"
      title="Light or dark mode"
      className={className}
    >
      <Icon d={icons.sun} size={16} className="light:hidden" />
      <Icon d={icons.moon} size={16} className="hidden light:block" />
    </button>
  );
}

/**
 * Account settings, theme and log out. In the sidebar it's a drop-up under your name; `compact` is your
 * avatar as a button that drops down from the left of the phone app bar (where the sidebar is hidden).
 */
export function AccountMenu({
  name,
  email,
  imageUrl,
  compact,
}: {
  name: string;
  email?: string;
  imageUrl?: string;
  compact?: boolean;
}) {
  const [theme, setTheme] = useState<Theme>("system");
  const pickTheme = (t: Theme) => (applyTheme(t), setTheme(t));

  return (
    <div className={compact ? "justify-self-start" : "mt-auto"}>
      <Menu
        label="Account"
        onOpen={() => setTheme((document.documentElement.dataset.theme as Theme | undefined) ?? "system")}
        className={
          compact
            ? "-ml-1.5 flex size-11 items-center justify-center rounded-full outline-none transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:opacity-80 motion-safe:active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-ring"
            : "flex w-full items-center justify-center gap-2.5 rounded-md p-2 text-left transition-colors outline-none hover:bg-surface light:hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring xl:justify-start"
        }
        panelClassName={
          compact ? "left-0 top-full mt-1 w-64 origin-top-left" : "bottom-full left-0 mb-2 w-60 xl:w-full"
        }
        button={
          compact ? (
            <Avatar name={name} src={imageUrl} size={32} />
          ) : (
            <>
              <Avatar name={name} src={imageUrl} size={36} />
              <span className="hidden min-w-0 flex-1 xl:block">
                <span className="block truncate text-sm font-medium leading-[18px]">{name}</span>
                <span className="block truncate text-[13px] leading-[17px] text-muted">
                  {email && maskEmail(email)}
                </span>
              </span>
              <Icon d="chevronUp" size={16} className="menu-chevron hidden shrink-0 text-muted xl:block" />
            </>
          )
        }
      >
        <Link href="/settings/account" role="menuitem" className={menuItem}>
          <Icon d={gear} size={16} className="text-muted" />
          Account settings
        </Link>
        <Link href="/settings/notifications" role="menuitem" className={menuItem}>
          <Icon d={icons.notifications} size={16} className="text-muted" />
          Notification settings
        </Link>
        <div className="-mx-1 my-1 h-px bg-border" />
        {/* Theme on one row: a segmented track of three icons. They're menuitemradios, so arrows reach them and
            picking one keeps the menu open. The track is `relative` with a fill, so it paints over the fluid highlight. */}
        <div className="flex items-center justify-between gap-2 py-1 pl-2.5 pr-1">
          <span className="text-muted">Theme</span>
          <div role="group" aria-label="Theme" className="relative flex gap-0.5 rounded-md bg-surface-pressed p-0.5">
            {themeOptions.map(({ value, label, icon }) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={theme === value}
                aria-label={label}
                title={label}
                onClick={() => pickTheme(value)}
                className={`dd-item flex size-7 items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${theme === value ? "bg-surface-hover text-foreground shadow-(--elev-thumb) light:bg-surface" : "text-muted hover:text-foreground"}`}
              >
                <Icon d={icon} size={15} />
              </button>
            ))}
          </div>
        </div>
        <div className="-mx-1 my-1 h-px bg-border" />
        <SignOutButton>
          <button type="button" role="menuitem" className={`${menuItem} text-danger`}>
            <Icon d={icons.logout} size={16} />
            Log out
          </button>
        </SignOutButton>
      </Menu>
    </div>
  );
}
