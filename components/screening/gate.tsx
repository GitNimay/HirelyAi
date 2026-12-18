"use client";

import { useState } from "react";
import { onboard, verify } from "@/app/interview/actions";
import type { CandidateView } from "@/lib/screening/interview";
import { cleanProfile, KINDS, NOTICE, type Profile } from "@/lib/screening/fields";
import { TurnstileField } from "../human-check";
import { F, input } from "../resume-fields-ui";
import { Alert, Head, primary } from "../step-frame";
import { Select } from "../kit";
import { Icon, icons } from "../ui";

const chevron = icons.chevronRight;
const field = (bad: boolean) =>
  `${input} h-10 ${bad ? "border-danger" : "border-line-control hover:border-line-control-hover"}`;
const date = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Details({ slug, initial, onDone }: { slug: string; initial: Partial<Profile>; onDone: () => void }) {
  const [p, setP] = useState<Record<string, string>>({
    years: "0",
    notice: "30d",
    ...Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, String(v ?? "")])),
  });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { missing } = cleanProfile(p);
  const bad = (k: string) => show && missing.includes(k);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setP({ ...p, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setShow(true);
    if (missing.length) return;
    setBusy(true);
    const r = await onboard(slug, p).catch(() => ({ error: "Couldn't save. Try again." }));
    setBusy(false);
    if ("error" in r) return setError(r.error);
    onDone();
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Head title="Your details" sub="Shared with the hiring team." />
      <F label="Full name" bad={bad("name")}>
        <input
          value={p.name ?? ""}
          onChange={set("name")}
          maxLength={60}
          autoComplete="name"
          className={field(bad("name"))}
        />
      </F>
      <div className="grid gap-5 sm:grid-cols-2">
        <F label="Phone number" bad={bad("phone")}>
          <input
            value={p.phone ?? ""}
            onChange={set("phone")}
            type="tel"
            maxLength={30}
            autoComplete="tel"
            placeholder="+91 98765 43210"
            className={field(bad("phone"))}
          />
        </F>
        <F label="Current city" bad={bad("city")}>
          <input
            value={p.city ?? ""}
            onChange={set("city")}
            maxLength={60}
            autoComplete="address-level2"
            placeholder="Pune"
            className={field(bad("city"))}
          />
        </F>
      </div>
      <F label="Current or most recent role" bad={bad("role")}>
        <input
          value={p.role ?? ""}
          onChange={set("role")}
          maxLength={80}
          placeholder="Frontend Engineer at Acme, or Final-year B.Tech student"
          className={field(bad("role"))}
        />
      </F>
      <div className="grid gap-5 sm:grid-cols-2">
        <F label="Years of experience">
          <input
            value={p.years}
            onChange={set("years")}
            type="number"
            min={0}
            max={50}
            inputMode="numeric"
            className={field(false)}
          />
        </F>
        <F label="Notice period">
          <Select
            value={p.notice}
            onChange={(notice) => setP({ ...p, notice })}
            className={`${field(false)} bg-surface`}
            options={Object.entries(NOTICE).map(([value, label]) => ({ value, label }))}
          />
        </F>
      </div>
      <F label="LinkedIn or portfolio" hint="optional">
        <input
          value={p.link ?? ""}
          onChange={set("link")}
          type="url"
          maxLength={200}
          placeholder="https://"
          className={field(false)}
        />
      </F>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end border-t border-border pt-5">
        <button aria-busy={busy} type="submit" className={primary} disabled={busy}>
          Continue
          <Icon d={chevron} size={16} />
        </button>
      </div>
    </form>
  );
}

/** Sign-in for every screening kind: the candidate ID and password from the applicant's own invite email. */
export function Gate({
  view,
  turnstile,
  onDone,
}: {
  view: CandidateView;
  turnstile: { sitekey: string; action: string };
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [human, setHuman] = useState(""); // Turnstile token
  const [resetHuman, setResetHuman] = useState(0);
  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    const r = await verify(view.slug, { ...fd, token: human }).catch(() => ({
      error: "Couldn't reach the server. Check your connection.",
    }));
    setBusy(false);
    if ("error" in r) return (setError(r.error), setHuman(""), setResetHuman((n) => n + 1)); // the token is spent either way
    onDone(); // the refreshed view knows the session
  }
  return (
    <form onSubmit={signIn} className="space-y-5">
      <Head title={`${KINDS[view.kind]} for ${view.title}`} sub="Use the details from your invitation email." />
      {/* Voice/MCQ invites from before candidate IDs used the application email (see legacySignIn); AI ones had a link */}
      <F
        label="Candidate ID"
        hint={view.kind === "ai" ? undefined : "invited before 4 Nov? use your application email"}
      >
        <input
          name="login"
          required
          maxLength={254}
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
          placeholder="XXXXXXXX"
          className={`${field(false)} font-mono uppercase`}
        />
      </F>
      <F label="Password">
        <input
          name="password"
          required
          maxLength={40}
          autoComplete="off"
          spellCheck={false}
          placeholder="xxxx-xxxx"
          className={`${field(false)} font-mono`}
        />
      </F>
      <TurnstileField {...turnstile} onToken={setHuman} reset={resetHuman} />
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
        <p className="text-xs text-muted" suppressHydrationWarning>
          Open until {date(view.deadline)}
        </p>
        <button aria-busy={busy} type="submit" className={primary} disabled={busy || !human}>
          Continue
          <Icon d={chevron} size={16} />
        </button>
      </div>
    </form>
  );
}
