"use client";

import { useId, useRef, useState } from "react";
import { saveNotificationPrefs } from "@/app/dashboard/actions";
import {
  GROUPS,
  INSTANT,
  type DigestCadence,
  type EmailMode,
  type Group,
  type GroupKey,
  type Prefs,
} from "@/lib/notification-prefs";
import { maskEmail } from "@/lib/profile-fields";
import { field } from "./form-field";
import { toast } from "./kit";

/**
 * Settings → Notifications: per group, in the app on or off, and email instantly / in the summary / never, plus the
 * summary's cadence and a pause for every notification email. Saved as soon as something changes (like X).
 * The rules behind the choices are in lib/notification-prefs.ts and docs/notifications.md.
 */
export function NotificationSettings({ initial, email }: { initial: Prefs; email: string }) {
  const [prefs, setPrefs] = useState(initial);
  const [saving, setSaving] = useState(false);
  // Saves are serialized: the newest prefs always win, even if an earlier save is slow
  const queue = useRef(Promise.resolve());
  const confirmed = useRef(initial);

  function change(next: Prefs) {
    setPrefs(next);
    setSaving(true);
    queue.current = queue.current.then(() =>
      saveNotificationPrefs(next).then(
        (saved) => {
          confirmed.current = saved;
        },
        () => {
          toast("Couldn't save your notification settings. Try again.", "error");
          setPrefs(confirmed.current);
        },
      ),
    );
    queue.current.finally(() => setSaving(false));
  }

  const setGroup = (key: GroupKey, patch: Partial<Prefs["groups"][GroupKey]>) =>
    change({ ...prefs, groups: { ...prefs.groups, [key]: { ...prefs.groups[key], ...patch } } });

  const sections = [...new Set(GROUPS.map((g) => g.section))];

  return (
    <div className="pb-16">
      <header className="sticky top-14 z-10 flex h-14 items-center justify-between border-b border-border bg-background px-4 sm:top-0 sm:px-5">
        <h1 className="text-sm font-medium">Notification settings</h1>
        <span className="text-xs text-muted" aria-live="polite">
          {saving ? "Saving…" : "Saved"}
        </span>
      </header>

      <section className="border-b border-border px-4 py-6 sm:px-5">
        <Toggle
          title="Notification emails"
          desc={
            email
              ? `Sent to ${maskEmail(email)}, for the things you choose below. Sign-in codes and interview invitations always arrive.`
              : "Add an email address in Account settings to get notification emails."
          }
          on={!prefs.paused}
          onChange={(on) => change({ ...prefs, paused: !on })}
        />
        <label className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Unread summary</span>
            <span className="block max-w-prose text-sm text-muted">
              One email with what you haven&apos;t seen yet, only when there&apos;s something new. Nothing in it is
              emailed twice.
            </span>
          </span>
          <select
            className={`${field} w-auto min-w-36`}
            value={prefs.digest}
            disabled={prefs.paused}
            onChange={(e) => change({ ...prefs, digest: e.target.value as DigestCadence })}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="off">Off</option>
          </select>
        </label>
      </section>

      {sections.map((section) => (
        <section key={section} className="border-b border-border px-4 py-6 sm:px-5">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted">{section}</h2>
          <ul className="mt-2">
            {GROUPS.filter((g) => g.section === section).map((g) => (
              <GroupRow
                key={g.key}
                group={g}
                value={prefs.groups[g.key]}
                paused={prefs.paused}
                digestOff={prefs.digest === "off"}
                onChange={(patch) => setGroup(g.key, patch)}
              />
            ))}
          </ul>
        </section>
      ))}

      <p className="px-4 py-6 text-xs text-muted sm:px-5">
        &quot;Right away&quot; emails wait a few minutes first and aren&apos;t sent if you&apos;ve already seen the
        notification in the app. Decisions on your applications are always emailed.
      </p>
    </div>
  );
}

const EMAIL_LABEL: Record<EmailMode, string> = { instant: "Right away", digest: "In the summary", off: "Off" };

function GroupRow({
  group,
  value,
  paused,
  digestOff,
  onChange,
}: {
  group: Group;
  value: Prefs["groups"][GroupKey];
  paused: boolean;
  digestOff: boolean;
  onChange: (patch: Partial<Prefs["groups"][GroupKey]>) => void;
}) {
  const id = useId();
  // "Right away" only means something for groups that have types worth their own email
  const canInstant = group.types.some((t) => INSTANT[t]);
  const note = group.inAppOnly
    ? "In the app only"
    : !value.app
      ? "Turn on in the app to get emails"
      : paused
        ? "Emails paused"
        : value.email === "digest" && digestOff
          ? "The summary is off"
          : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-dashed border-border py-4 last:border-b-0">
      <div className="min-w-0 flex-1 basis-60">
        <p id={`${id}-t`} className="text-sm font-medium">
          {group.label}
        </p>
        <p id={`${id}-d`} className="mt-0.5 max-w-prose text-sm text-muted">
          {group.desc}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <span className="flex items-center gap-2 text-xs text-muted">
          In app
          <Switch on={value.app} labelledBy={`${id}-t`} describedBy={`${id}-d`} onChange={(app) => onChange({ app })} />
        </span>
        {!group.inAppOnly && (
          <label className="flex items-center gap-2 text-xs text-muted">
            Email
            <select
              className={`${field} h-9 w-auto min-w-36`}
              aria-describedby={`${id}-d`}
              value={value.email}
              disabled={!value.app || paused}
              onChange={(e) => onChange({ email: e.target.value as EmailMode })}
            >
              {(["instant", "digest", "off"] as const)
                .filter((m) => m !== "instant" || canInstant)
                .map((m) => (
                  <option key={m} value={m}>
                    {EMAIL_LABEL[m]}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {note && <p className="w-full text-xs text-muted">{note}</p>}
    </li>
  );
}

function Toggle({
  title,
  desc,
  on,
  onChange,
}: {
  title: string;
  desc: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        <h2 id={`${id}-t`} className="text-sm font-medium">
          {title}
        </h2>
        <p id={`${id}-d`} className="mt-1 max-w-prose text-sm text-muted">
          {desc}
        </p>
      </div>
      <Switch on={on} labelledBy={`${id}-t`} describedBy={`${id}-d`} onChange={onChange} />
    </div>
  );
}

/** Same switch as Account settings → Usage analytics. */
function Switch({
  on,
  labelledBy,
  describedBy,
  onChange,
}: {
  on: boolean;
  labelledBy: string;
  describedBy?: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={() => onChange(!on)}
      // The visible track is small; the ::after area makes the tap target 40px for touch
      className={`relative mt-0.5 inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-[background-color,border-color] duration-[120ms] ease-(--ease-step) outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none ${on ? "border-foreground bg-foreground" : "border-foreground/50 bg-background hover:border-foreground"}`}
    >
      <span
        className={`size-[18px] rounded-full transition-[translate,background-color] duration-[120ms] ease-(--ease-step) motion-reduce:transition-none ${on ? "translate-x-[18px] bg-background" : "translate-x-0.5 bg-foreground/80"}`}
      />
    </button>
  );
}
