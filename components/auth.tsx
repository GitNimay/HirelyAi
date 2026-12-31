"use client";

import { useSignIn, useSignUp } from "@clerk/nextjs";
import type { OAuthStrategy, SetActiveNavigate } from "@clerk/nextjs/types";
import Link from "next/link";
import { TriangleAlert } from "@keyline-icons/react";
import { lazy, Suspense, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { errorText, providerIcons, providers } from "./auth-shared";
import { ssoSignIn, ssoSignUp } from "@/lib/sso";
import { LogoMark } from "./hero-logo";
import { MadeBy } from "./made-by";
import { useClientValue } from "./client-value";

// Callers that already load the auth chunk keep this path. Shells that only need the mark import hero-logo.
export { Logo } from "./hero-logo";
// Same for the error copy and social buttons: account and onboarding import auth-shared so they don't load this form.
export { errorText, providerIcons, providers };

// The code boxes (and the animation library they use) are only needed on the second step: fetched once an email is typed
const loadCodeField = () => import("./input-otp");
const CodeField = lazy(() => loadCodeField().then((m) => ({ default: m.CodeField })));

type Result = Promise<{ error: unknown }>;

// Full page load, not router.push: Clerk's Next.js integration runs router.refresh() right after setActive, and in
// vinext that refresh supersedes a pending push, leaving a signed-in user on /sign-in. A document navigation can't be
// cancelled that way (and /sign-in itself redirects signed-in users, as a second net).
/** Where to land after signing in: back to a shared report (?next=/r/<token>, the only return allowed), else the app. */
const landing = () => {
  const next = typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("next") ?? "");
  return /^\/r\/[0-9a-f]{32}$/.test(next) ? next : "/dashboard";
};
const navigate: SetActiveNavigate = ({ decorateUrl }) => window.location.assign(decorateUrl(landing()));

/* ---------- Shared UI ---------- */

// 32px controls, like the rest of the app; on phones 40px (and 16px text in the field so iOS never zooms)
const btn =
  "flex h-8 w-full items-center justify-center gap-2 rounded-md text-[13px] font-medium max-sm:h-10 max-sm:text-sm transition-[background-color,box-shadow,scale] duration-[120ms] ease-(--ease-step) motion-safe:active:scale-[0.98] disabled:cursor-not-allowed";
// Quartz keys, same tx-* utilities as the app's buttons (globals.css)
const btnSecondary = `${btn} relative tx-secondary`;
const btnPrimary = `${btn} relative tx-primary`;
/** Verify before all six digits are in: a flat, quiet block instead of a faded key. */
const btnIdle = `${btn} bg-foreground/[0.06] text-muted`;
const input =
  "h-8 w-full rounded-md border border-line-control shadow-(--elev-control) hover:border-line-control-hover bg-surface px-3 text-base font-medium max-sm:h-10 text-foreground placeholder:text-muted outline-none focus:border-ring sm:text-[13px]";
const textLink = "hover:underline underline-offset-2 max-sm:py-2";

/** ErrorText (ui.tsx) without that module's whole icon set. */
const ErrorLine = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="enter-up flex items-start gap-1.5 text-[13px] leading-5 text-danger">
    <TriangleAlert size={14} strokeWidth={1.75} className="mt-[3px] shrink-0" />
    <span className="min-w-0 break-words">{children}</span>
  </p>
);

/** Stagger slot for the phone entrance (.auth-row in globals.css). */
const row = (i: number) => ({ "--i": i }) as CSSProperties;

/** The auth page: one narrow centered column, the credit at the foot of the page. One spacing scale throughout: 8px
 *  inside a group, 16 between its parts, 24 between sections, 32 before the footer. With `busy` (a status
 *  label) it is the centered waiting screen instead: a spinner under the title, above `children`. */
export function Shell({
  title,
  subtitle,
  children,
  footer,
  busy,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  busy?: string;
}) {
  return (
    <main
      className={`grid min-h-dvh flex-1 grid-cols-1 grid-rows-[1fr_auto_1fr] justify-items-center px-6 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)] ${busy ? "" : "max-sm:grid-rows-[0_auto_1fr] max-sm:pt-[calc(env(safe-area-inset-top)+4rem)]"}`}
    >
      {/* The min height keeps the logo and title in the same place on every step */}
      <div
        className={`row-start-2 w-full max-w-[280px] max-sm:max-w-[320px] ${busy ? "flex flex-col items-center" : "sm:min-h-[312px]"}`}
      >
        <div style={row(0)} className={`auth-row flex flex-col items-center text-center ${busy ? "" : "mb-6"}`}>
          <Link
            href="/"
            prefetch={false} // the whole landing page, for a link hardly anyone follows from here
            aria-label="Hirely AI home"
            className="rounded-sm opacity-25 transition-opacity hover:opacity-50 focus-visible:opacity-100"
          >
            <LogoMark size={28} padded={false} still />
          </Link>
          <h1 className="mt-4 text-lg leading-6 font-medium tracking-[-0.01em] text-balance max-sm:text-xl">{title}</h1>
          {subtitle && (
            <p className="mt-1 max-w-full text-[13px] leading-5 text-balance break-words text-muted max-sm:text-sm">
              {subtitle}
            </p>
          )}
        </div>
        {busy && (
          <span role="status" className="mt-6 flex">
            <span className="size-4 animate-spin rounded-full border-[1.5px] border-border border-t-foreground" />
            <span className="sr-only">{busy}</span>
          </span>
        )}
        {children}
        {footer && (
          <p
            style={row(5)}
            className="auth-row mt-8 text-center text-[13px] leading-5 text-muted max-sm:text-sm max-sm:leading-5"
          >
            {footer}
          </p>
        )}
      </div>
      <MadeBy className="row-start-3 self-end pt-8" />
    </main>
  );
}

/** The sign-in / sign-up page: email or social first, then the emailed code. */
function AuthFlow({
  title,
  cta,
  busy,
  footer,
  children,
  sso,
  sendCode,
  verifyCode,
}: {
  title: string;
  cta: string;
  busy: boolean;
  footer: ReactNode;
  children?: ReactNode;
  sso: (strategy: OAuthStrategy) => Result;
  sendCode: (email: string) => Result;
  verifyCode: (code: string) => Promise<void | { error: unknown }>;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  // The form is in the server HTML. Until React takes over, the buttons are off (a native submit would put the email
  // in the URL) without looking it. After that a click is safe even before Clerk loads: its methods wait for it.
  const ready = useClientValue(() => true, false);
  // "Last used" hint on the method this browser signed in with before (storage can throw: no hint then)
  const last = useClientValue(() => {
    try {
      return localStorage.getItem("last-auth");
    } catch {
      return null;
    }
  }, null);
  // Back from a provider that didn't finish (app/sso-callback). Any new try clears it
  const ssoFailed = useClientValue(() => new URLSearchParams(window.location.search).has("sso"), false);
  const [tried, setTried] = useState(false);
  const notice = error || (ssoFailed && !tried ? "That sign-in didn't finish. Please try again." : "");
  const remember = (method: string) => {
    try {
      localStorage.setItem("last-auth", method);
    } catch {}
  };

  const run = async (key: string, fn: () => Promise<void | { error: unknown }>) => {
    setError("");
    setTried(true);
    setPending(key);
    // A throw must never leave the button spinning
    const res = await fn().catch((error: unknown) => ({ error }));
    setPending(null);
    if (res?.error) {
      setError(errorText(res.error));
      return false;
    }
    return true;
  };

  const onEmail = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Read from the form, not state: text typed before hydration never fires onChange
    const address = String(new FormData(e.currentTarget).get("email")).trim();
    setEmail(address);
    remember("email");
    if (await run("email", () => sendCode(address))) setStep("code");
  };
  const onCode = (e: FormEvent) => {
    e.preventDefault();
    run("code", () => verifyCode(code));
  };
  // Full-page redirect, Clerk's documented flow: a popup's opener link can be severed by the provider's
  // cross-origin pages, leaving the flow hung.
  const onSso = (strategy: OAuthStrategy) => {
    remember(strategy);
    run(strategy, () => sso(strategy));
  };
  const disabled = busy || pending !== null;
  const dim = ready ? "disabled:opacity-60" : "";

  if (step === "code") {
    const filled = code.length === 6;
    return (
      <Shell
        title="Check your email"
        subtitle={
          <>
            We sent a 6-digit code to <span className="font-medium text-foreground">{email}</span>
          </>
        }
      >
        <form onSubmit={onCode} className="space-y-4">
          <div className="space-y-2">
            {/* Usually here already; if not, hold the row's height so nothing jumps */}
            <Suspense fallback={<div className="h-10" />}>
              <CodeField value={code} onChange={setCode} processing={pending === "code"} invalid={!!error} boxed />
            </Suspense>
            {error && <ErrorLine>{error}</ErrorLine>}
          </div>
          <button
            aria-busy={pending === "code"}
            type="submit"
            className={filled ? `${btnPrimary} ${dim}` : btnIdle}
            disabled={disabled || !filled}
          >
            Verify
          </button>
          <div className="flex justify-between text-[13px] leading-5 max-sm:-my-2 max-sm:text-sm max-sm:leading-5">
            <button
              type="button"
              className={`text-muted hover:text-foreground ${textLink}`}
              onClick={() => {
                setStep("email");
                setCode("");
                setError("");
              }}
            >
              Use a different email
            </button>
            <button
              aria-busy={pending === "resend"}
              type="button"
              className={`font-medium text-foreground disabled:opacity-60 ${textLink}`}
              disabled={disabled}
              onClick={() => run("resend", () => sendCode(email))}
            >
              Resend code
            </button>
          </div>
        </form>
        {children}
      </Shell>
    );
  }

  return (
    <Shell title={title} footer={footer}>
      <form onSubmit={onEmail} style={row(1)} className="auth-row space-y-2">
        <input
          className={input}
          type="email"
          name="email"
          defaultValue={email}
          placeholder="Email address"
          aria-label="Email address"
          autoComplete="email"
          onFocus={() => void loadCodeField().catch(() => {})}
          required
        />
        {notice && <ErrorLine>{notice}</ErrorLine>}
        <button
          aria-busy={pending === "email"}
          type="submit"
          className={`${btnPrimary} ${dim}`}
          disabled={disabled || !ready}
        >
          {cta}
          {last === "email" && (
            <span className="absolute right-2 rounded-sm border border-current/20 px-1.5 text-xs leading-5 font-normal opacity-70">
              Last used
            </span>
          )}
        </button>
      </form>

      <div style={row(2)} className="auth-row my-6 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        or continue with
        <span className="h-px flex-1 bg-border" />
      </div>

      <div style={row(3)} className="auth-row grid grid-cols-3 gap-2">
        {providers.map(({ strategy, label }) => (
          <button
            aria-busy={pending === strategy}
            key={strategy}
            type="button"
            title={`Continue with ${label}`}
            aria-label={`Continue with ${label}${last === strategy ? ", last used" : ""}`}
            className={`${btnSecondary} ${dim} [&>svg]:scale-[0.89]`}
            disabled={disabled || !ready}
            onClick={() => onSso(strategy)}
          >
            {providerIcons[strategy]}
            {/* A tag on the button's top edge, clear of the icon */}
            {last === strategy && (
              <span className="absolute -top-[9px] rounded-sm border border-line-control bg-background px-1 text-[11px] leading-3 font-normal whitespace-nowrap text-muted">
                Last used
              </span>
            )}
          </button>
        ))}
      </div>
      {children}
    </Shell>
  );
}

/** The switch between sign-in and sign-up, under the form. */
const switchLink = (href: string, label: string) => (
  <Link href={href} className={`font-medium text-foreground ${textLink}`}>
    {label}
  </Link>
);

/* ---------- Flows ---------- */

export function SignInForm() {
  const { signIn, fetchStatus } = useSignIn();

  return (
    <AuthFlow
      title="Log in to Hirely AI"
      footer={<>Don&apos;t have an account? {switchLink("/sign-up", "Sign up")}</>}
      cta="Log in"
      busy={fetchStatus === "fetching"}
      sso={(strategy) => ssoSignIn(signIn, { strategy, redirectUrl: landing(), redirectCallbackUrl: "/sso-callback" })}
      sendCode={(emailAddress) => signIn.emailCode.sendCode({ emailAddress })}
      verifyCode={async (code) => {
        const res = await signIn.emailCode.verifyCode({ code });
        if (res.error) return res;
        if (signIn.status === "complete") return signIn.finalize({ navigate });
        return { error: new Error(`Additional step required (${signIn.status}).`) };
      }}
    />
  );
}

export function SignUpForm() {
  const { signUp, fetchStatus } = useSignUp();

  return (
    <AuthFlow
      title="Create your account"
      footer={<>Already have an account? {switchLink("/sign-in", "Log in")}</>}
      cta="Sign up"
      busy={fetchStatus === "fetching"}
      sso={(strategy) => ssoSignUp(signUp, { strategy, redirectUrl: landing(), redirectCallbackUrl: "/sso-callback" })}
      sendCode={async (emailAddress) => {
        const res = await signUp.create({ emailAddress });
        return res.error ? res : signUp.verifications.sendEmailCode();
      }}
      verifyCode={async (code) => {
        const res = await signUp.verifications.verifyEmailCode({ code });
        if (res.error) return res;
        if (signUp.status === "complete") return signUp.finalize({ navigate });
        return { error: new Error(`Missing: ${signUp.missingFields.join(", ") || signUp.status}`) };
      }}
    >
      {/* Clerk bot protection renders its CAPTCHA here */}
      <div id="clerk-captcha" className="mt-3" />
    </AuthFlow>
  );
}
