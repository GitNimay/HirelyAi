"use client";

import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import type { OAuthStrategy, SetActiveNavigate } from "@clerk/nextjs/types";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { errorText, providerIcons, providers } from "./auth-shared";
import { LogoMark } from "./hero-logo";
import { MadeBy } from "./made-by";
import { CodeField } from "./input-otp";
import { useClientValue } from "./kit";
import { Loading, Skeleton, times } from "./skeleton";

// Callers that already load the auth chunk keep this path. Shells that only need the mark import hero-logo.
export { Logo } from "./hero-logo";
// Same for the error copy and social buttons: account and onboarding import auth-shared so they don't load this form.
export { errorText, providerIcons, providers };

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

const btn =
  "flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium transition-[box-shadow,transform,scale] duration-150 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
// Texture look, same tx-* utilities as the app's buttons (globals.css)
const btnSecondary = `${btn} relative tx-secondary`;
const btnPrimary = `${btn} tx-primary`;
const input =
  "h-10 w-full rounded-lg border border-border bg-surface px-3 text-base text-foreground placeholder:text-muted outline-none transition-shadow focus:border-ring focus:ring-1 focus:ring-ring sm:text-sm";

/** Under the sign-in / sign-up footers: back to the landing page. */
const homeLink = (
  <Link href="/" className="mt-3 block text-xs text-muted hover:text-foreground hover:underline underline-offset-2">
    Go to home
  </Link>
);

/** The auth card. Until Clerk has loaded in the browser the form is placeholders; with `busy` (a status label) it stays so, above `children`. */
export function Shell({
  title,
  subtitle,
  children,
  footer,
  busy,
}: {
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  busy?: string;
}) {
  const { isLoaded } = useAuth();
  return (
    <main className="flex min-h-dvh flex-1 flex-col lg:flex-row-reverse">
      {/* Art panel: top banner on phone/tablet, left half on desktop */}
      <aside className="relative flex h-60 shrink-0 flex-col justify-between overflow-hidden bg-background px-6 pb-6 pt-8 md:h-[360px] md:p-8 lg:h-auto lg:w-1/2 lg:p-10">
        {/* Sky art, day sky in light mode and night sky in dark mode */}
        <img
          src="/auth-sky-dark.webp"
          alt=""
          aria-hidden
          className="art-in absolute inset-0 size-full object-cover light:hidden"
        />
        <img
          src="/auth-sky-light.webp"
          alt=""
          aria-hidden
          className="art-in absolute inset-0 hidden size-full object-cover light:block"
        />
        <div className="relative">
          <LogoMark size={36} still className="text-white" />
        </div>
        <div className="relative">
          <p className="font-display text-[28px] leading-8 tracking-tight text-white md:text-4xl md:leading-10 lg:text-[44px] lg:leading-12">
            Hire character. Train skill.
          </p>
          <p className="mt-2 text-sm font-medium tracking-wide text-white md:mt-3">— Peter Schutz</p>
        </div>
      </aside>
      <div className="flex flex-1 items-center justify-center px-6 py-10 md:p-10">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 flex flex-col items-center text-center">
            <span className="hidden lg:block">
              <LogoMark size={36} still className="opacity-25" />
            </span>
            <h1 className="mt-0 lg:mt-6 font-display text-xl font-normal text-balance">{title}</h1>
            <p className="mt-1.5 text-sm text-muted">{subtitle}</p>
          </div>
          {isLoaded && !busy ? (
            children
          ) : (
            <Loading label={busy}>
              <div className="space-y-3">
                {times(3, (i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
              <div className="my-6 flex items-center gap-3 text-xs uppercase text-muted">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>
              <div className="space-y-3">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            </Loading>
          )}
          {busy && children}
          {footer && <p className="mt-8 text-center text-sm text-muted">{footer}</p>}
          <MadeBy className="mt-8 text-center" />
        </div>
      </div>
    </main>
  );
}

/** Social buttons + divider + email/OTP form, shared by sign-in and sign-up. */
function AuthBody({
  cta,
  busy,
  sso,
  sendCode,
  verifyCode,
}: {
  cta: string;
  busy: boolean;
  sso: (strategy: OAuthStrategy) => Result;
  sendCode: (email: string) => Result;
  verifyCode: (code: string) => Promise<void | { error: unknown }>;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  // "Last used" hint on the method this browser signed in with before (storage can throw: no hint then)
  const last = useClientValue(() => {
    try {
      return localStorage.getItem("last-auth");
    } catch {
      return null;
    }
  }, null);
  const remember = (method: string) => {
    try {
      localStorage.setItem("last-auth", method);
    } catch {}
  };

  const run = async (key: string, fn: () => Promise<void | { error: unknown }>) => {
    setError("");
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

  const onEmail = async (e: FormEvent) => {
    e.preventDefault();
    remember("email");
    if (await run("email", () => sendCode(email.trim()))) setStep("code");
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

  if (step === "code") {
    return (
      <form onSubmit={onCode} className="space-y-3">
        <p className="text-center text-sm text-muted">
          We sent a 6-digit code to <span className="text-foreground">{email}</span>
        </p>
        <CodeField value={code} onChange={setCode} processing={pending === "code"} invalid={!!error} />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button
          aria-busy={pending === "code"}
          type="submit"
          className={btnPrimary}
          disabled={disabled || code.length !== 6}
        >
          Verify
        </button>
        <div className="flex justify-between text-sm">
          <button
            type="button"
            className="text-muted hover:text-foreground hover:underline underline-offset-2"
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
            className="text-link hover:underline underline-offset-2 disabled:opacity-60"
            disabled={disabled}
            onClick={() => run("resend", () => sendCode(email.trim()))}
          >
            Resend code
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {providers.map(({ strategy, label }) => (
          <button
            aria-busy={pending === strategy}
            key={strategy}
            type="button"
            className={btnSecondary}
            disabled={disabled}
            onClick={() => onSso(strategy)}
          >
            <span className="absolute left-4 flex w-5 shrink-0 justify-center">{providerIcons[strategy]}</span>
            {`Continue with ${label}`}
            {last === strategy && <LastUsed />}
          </button>
        ))}
      </div>

      <div className="my-6 flex items-center gap-3 text-xs uppercase text-muted">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={onEmail} className="space-y-3">
        <input
          className={input}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          aria-label="Email address"
          autoComplete="email"
          autoFocus
          required
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button aria-busy={pending === "email"} type="submit" className={`${btnPrimary} relative`} disabled={disabled}>
          {cta}
          {last === "email" && <LastUsed />}
        </button>
      </form>
    </>
  );
}

const LastUsed = () => (
  <span className="absolute right-3 rounded-full border border-current/20 px-2 py-0.5 text-xs font-normal opacity-70">
    Last used
  </span>
);

/* ---------- Flows ---------- */

export function SignInForm() {
  const { signIn, fetchStatus } = useSignIn();

  return (
    <Shell
      title="Welcome back"
      subtitle="Log in to your account"
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link href="/sign-up" className="text-link hover:underline underline-offset-2">
            Sign up
          </Link>
          {homeLink}
        </>
      }
    >
      <AuthBody
        cta="Log in"
        busy={fetchStatus === "fetching"}
        sso={(strategy) => signIn.sso({ strategy, redirectUrl: landing(), redirectCallbackUrl: "/sso-callback" })}
        sendCode={(emailAddress) => signIn.emailCode.sendCode({ emailAddress })}
        verifyCode={async (code) => {
          const res = await signIn.emailCode.verifyCode({ code });
          if (res.error) return res;
          if (signIn.status === "complete") return signIn.finalize({ navigate });
          return { error: new Error(`Additional step required (${signIn.status}).`) };
        }}
      />
    </Shell>
  );
}

export function SignUpForm() {
  const { signUp, fetchStatus } = useSignUp();

  return (
    <Shell
      title="Create your account"
      subtitle="Join Hirely AI to connect and grow"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/sign-in" className="text-link hover:underline underline-offset-2">
            Log in
          </Link>
          {homeLink}
        </>
      }
    >
      <AuthBody
        cta="Sign up"
        busy={fetchStatus === "fetching"}
        sso={(strategy) => signUp.sso({ strategy, redirectUrl: landing(), redirectCallbackUrl: "/sso-callback" })}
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
      />
      {/* Clerk bot protection renders its CAPTCHA here */}
      <div id="clerk-captcha" className="mt-3" />
    </Shell>
  );
}
