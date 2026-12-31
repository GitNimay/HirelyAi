"use client";

import { useSession } from "@clerk/nextjs";
import { motion, useReducedMotion } from "motion/react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createMyProfile, extractFromText } from "@/app/onboarding/actions";
import {
  emptyResume,
  MAX_RESUME_PDF_BYTES,
  mergeResume,
  missingFields,
  validPhone,
  type Resume,
} from "@/lib/resume-fields";
import { maskEmail } from "@/lib/profile-fields";
import { errorText } from "./auth-shared";
import { useSignOut } from "./use-sign-out";
import { CodeField } from "./input-otp";
import { F, input, StatusPicker } from "./resume-fields-ui";
import { ResumeEditorSkeleton } from "./skeleton";
import { Alert, Head, primary, StepFrame, ThemeToggle } from "./step-frame";
import { btnGhost, Icon, icons } from "./ui";

// The editor pulls company search and the rest of the resume form. Start it with this page so review doesn't wait,
// and keep it out of the first chunk. The skeleton is the editor half of app/settings/resume/loading.tsx (no "Edit resume" header).
const loadResumeEditor = () => import("./resume-editor");
const ResumeEditor = dynamic(() => loadResumeEditor().then((m) => m.ResumeEditor), {
  loading: () => <ResumeEditorSkeleton />,
});

type Step = "details" | "method" | "reading" | "review" | "verify" | "done";
const STEPS: { id: Step; label: string }[] = [
  { id: "details", label: "Your details" },
  { id: "method", label: "Choose a method" },
  { id: "review", label: "Review profile" },
  { id: "verify", label: "Verify email" },
  { id: "done", label: "All set" },
];
const order = (s: Step) => (s === "reading" ? 1 : STEPS.findIndex((x) => x.id === s));

const upload = icons.upload;
const chevron = icons.chevronRight;

/** PDF → plain text here in the browser (unpdf, loaded only when someone uploads), so the server never parses PDFs. */
async function pdfText(f: File) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(await f.arrayBuffer())), {
    mergePages: true,
  });
  return text;
}

/**
 * First sign-in: contact details → resume upload (AI fills the form) or manual entry → review, with anything
 * missing highlighted → email code from Clerk (even after Google/GitHub/X sign-in) → saved, then the dashboard. Layout follows the reference: title left, card centre, steps right.
 */
export function Onboarding({ initial }: { initial: { name: string; email: string; phone: string } }) {
  const router = useRouter();
  const { session } = useSession();
  const signOut = useSignOut();
  const reduce = useReducedMotion();
  const [step, setStep] = useState<Step>("details");
  const [r, setR] = useState<Resume>({ ...emptyResume(), ...initial });
  const [show, setShow] = useState(false);
  const [fromPdf, setFromPdf] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [code, setCode] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const missing = missingFields(r);
  const go = (s: Step) => (setError(""), setStep(s), window.scrollTo({ top: 0 }));

  useEffect(() => {
    void loadResumeEditor();
  }, []);

  useEffect(() => {
    if (step !== "done") return;
    const t = setTimeout(() => router.replace("/dashboard"), 2500);
    return () => clearTimeout(t);
  }, [step, router]);

  const detailsBad = { name: !r.name.trim(), phone: !validPhone(r.phone), city: !r.city.trim() };
  function submitDetails(e: React.FormEvent) {
    e.preventDefault();
    setShow(true);
    if (Object.values(detailsBad).some(Boolean)) return;
    setShow(false);
    go("method");
  }

  async function read(f: File | undefined) {
    if (!f) return;
    if (f.type !== "application/pdf") return setError("Upload your resume as a PDF");
    if (f.size > MAX_RESUME_PDF_BYTES) return setError("Resume must be 5 MB or smaller");
    go("reading");
    let text: string;
    try {
      text = await pdfText(f);
    } catch {
      setStep("method");
      return setError("We couldn't open that PDF. Try another file, or fill in your details manually.");
    }
    const res = await extractFromText(text).catch(() => ({
      error: "Upload failed. Check your connection and try again.",
    }));
    if ("error" in res) {
      setStep("method");
      return setError(res.error);
    }
    const next = mergeResume(r, res.resume);
    setR(next);
    setFromPdf(true);
    setShow(true); // point out what the resume didn't have straight away
    go("review");
  }

  async function save() {
    setShow(true);
    if (missing.length) {
      setError("Fill in the highlighted fields to continue.");
      document.querySelector(".border-danger, .text-danger")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    go("verify");
    sendCode();
  }

  // Clerk session verification: Clerk emails the code and checks it; a pass refreshes the session's first-factor age,
  // which createMyProfile requires.
  async function sendCode() {
    if (!session) return;
    setBusy(true);
    setError("");
    setCode("");
    try {
      const v = await session.startVerification({ level: "first_factor" });
      const emails = v.supportedFirstFactors?.filter((x) => x.strategy === "email_code") ?? [];
      const f = emails.find((x) => x.primary) ?? emails[0];
      if (!f || f.strategy !== "email_code") throw new Error("Your account has no email address to verify.");
      await session.prepareFirstFactorVerification({ strategy: "email_code", emailAddressId: f.emailAddressId });
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const v = await session.attemptFirstFactorVerification({ strategy: "email_code", code });
      if (v.status !== "complete") throw new Error("That code didn't work. Try again.");
      await session.getToken({ skipCache: true }); // the server reads the new verification age from the token
      const res = await createMyProfile(r).catch(() => ({ error: "Couldn't save. Try again." }));
      if ("error" in res) throw new Error(res.error);
      go("done");
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  const current = order(step);
  const card: Record<Step, ReactNode> = {
    details: (
      <form onSubmit={submitDetails} noValidate className="space-y-5">
        <Head
          title="Tell us about yourself"
          sub="Recruiters use these to reach you. Only people you apply to see your phone number."
        />
        <F label="Full name" bad={show && detailsBad.name}>
          <input
            value={r.name}
            onChange={(e) => setR({ ...r, name: e.target.value })}
            maxLength={50}
            autoComplete="name"
            autoFocus
            placeholder="Ada Lovelace"
            className={`${input} h-10 max-sm:text-base ${show && detailsBad.name ? "border-danger" : "border-line-control hover:border-line-control-hover"}`}
          />
        </F>
        <div className="grid gap-5 sm:grid-cols-2">
          <F label="Phone number" bad={show && detailsBad.phone}>
            <input
              value={r.phone}
              onChange={(e) => setR({ ...r, phone: e.target.value })}
              type="tel"
              maxLength={30}
              autoComplete="tel"
              placeholder="+91 98765 43210"
              className={`${input} h-10 max-sm:text-base ${show && detailsBad.phone ? "border-danger" : "border-line-control hover:border-line-control-hover"}`}
            />
          </F>
          <F label="Current city" bad={show && detailsBad.city}>
            <input
              value={r.city}
              onChange={(e) => setR({ ...r, city: e.target.value })}
              maxLength={60}
              autoComplete="address-level2"
              placeholder="Pune"
              className={`${input} h-10 max-sm:text-base ${show && detailsBad.city ? "border-danger" : "border-line-control hover:border-line-control-hover"}`}
            />
          </F>
        </div>
        <F label="Which describes you best?">
          <StatusPicker value={r.status} onChange={(status) => setR({ ...r, status })} />
        </F>
        <div className="flex justify-end border-t border-border pt-5">
          <button type="submit" className={primary}>
            Continue
            <Icon d={chevron} size={16} />
          </button>
        </div>
      </form>
    ),
    method: (
      <div className="space-y-5">
        <Head
          title="Build your profile"
          sub="Start from your resume, or add your details yourself. You can edit everything later."
        />
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => file.current?.click()}
            onDragOver={(e) => (e.preventDefault(), setDrag(true))}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => (e.preventDefault(), setDrag(false), read(e.dataTransfer.files[0]))}
            className={`${option} ${drag ? "border-foreground bg-surface-hover" : ""}`}
          >
            <Badge tone="text-link">
              <Icon d={upload} size={16} />
            </Badge>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Upload your resume</span>
              <span className="block text-sm text-muted">PDF up to 5 MB. We&apos;ll fill in your profile for you.</span>
            </span>
            <span className="hidden rounded-sm border border-border px-2 py-0.5 text-xs text-muted sm:inline">
              Recommended
            </span>
            <Icon d={chevron} size={16} className="text-muted" />
          </button>
          <input
            ref={file}
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => (read(e.target.files?.[0]), (e.target.value = ""))}
          />
          <button type="button" onClick={() => (setFromPdf(false), setShow(false), go("review"))} className={option}>
            <Badge tone="text-success">
              <Icon d={icons.edit} size={16} />
            </Badge>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Fill in manually</span>
              <span className="block text-sm text-muted">Add your experience, education, projects and skills.</span>
            </span>
            <Icon d={chevron} size={16} className="text-muted" />
          </button>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex border-t border-border pt-5">
          <button type="button" onClick={() => go("details")} className={btnGhost}>
            <Icon d={icons.back} size={14} />
            Back
          </button>
        </div>
      </div>
    ),
    reading: (
      <div className="flex flex-col items-center py-10 text-center" aria-live="polite">
        <span className="size-10 animate-spin rounded-full border-2 border-border border-t-foreground" />
        <h2 className="mt-6 font-display text-xl font-normal">Reading your resume…</h2>
        <p className="mt-1 max-w-xs text-sm text-muted">
          Pulling out your experience, education and skills. This takes about 10–20 seconds.
        </p>
      </div>
    ),
    review: (
      <div className="space-y-6">
        <Head
          title="Review your profile"
          sub={
            fromPdf
              ? "We filled this in from your resume. Check it over and complete anything highlighted."
              : "Add what you have. Fields marked Required are needed to continue."
          }
        />
        {fromPdf && missing.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-muted">
            <Icon d={icons.notifications} size={16} className="mt-px shrink-0 text-foreground" />
            <span>
              Your resume didn&apos;t include {missing.length === 1 ? "one detail" : `${missing.length} details`} we
              need. They&apos;re marked <span className="text-danger">Required</span> below.
            </span>
          </p>
        )}
        <ResumeEditor value={r} onChange={setR} missing={missing} show={show} />
        {error && <Alert>{error}</Alert>}
        <div className="sticky bottom-0 -mx-6 flex items-center justify-between gap-3 border-t border-border bg-background px-6 py-4 sm:-mx-8 sm:px-8">
          <button type="button" onClick={() => go("method")} className={btnGhost} disabled={busy}>
            <Icon d={icons.back} size={14} />
            Back
          </button>
          <button type="button" onClick={save} className={primary} disabled={busy}>
            Continue
            <Icon d={chevron} size={16} />
          </button>
        </div>
      </div>
    ),
    verify: (
      <form onSubmit={verify} className="space-y-5">
        <Head
          title="Verify your email"
          sub={`We sent a 6-digit code to ${initial.email ? maskEmail(initial.email) : "your email"}. This confirms the address recruiters will use to reach you, even if you signed in with Google, GitHub or X.`}
        />
        <CodeField value={code} onChange={setCode} processing={busy} invalid={!!error} />
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => go("review")} className={btnGhost} disabled={busy}>
            <Icon d={icons.back} size={14} />
            Back
          </button>
          <span className="flex w-full flex-col-reverse items-center gap-3 sm:w-auto sm:flex-row sm:gap-4">
            <button
              type="button"
              onClick={sendCode}
              className="text-sm text-link hover:underline disabled:opacity-60"
              disabled={busy}
            >
              Resend code
            </button>
            <button
              aria-busy={busy}
              type="submit"
              className={`${primary} w-full sm:w-auto`}
              disabled={busy || code.length !== 6}
            >
              Verify & create profile
            </button>
          </span>
        </div>
      </form>
    ),
    done: (
      <div className="flex flex-col items-center py-10 text-center" aria-live="polite">
        <motion.span
          initial={reduce ? false : { scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 18 }}
          className="flex size-12 items-center justify-center rounded-full bg-success/15 text-success"
        >
          <Icon d={icons.check} size={24} />
        </motion.span>
        <h2 className="mt-5 font-display text-xl font-normal">Your profile has been created</h2>
        <p className="mt-1 text-sm text-muted">Welcome aboard, {r.name.split(" ")[0]}. Taking you to your dashboard…</p>
        <button type="button" onClick={() => router.replace("/dashboard")} className={`${primary} mt-8`}>
          Go to dashboard
        </button>
      </div>
    ),
  };

  return (
    <StepFrame
      title="Set up your profile"
      steps={STEPS.map((s) => s.label)}
      current={current}
      stepKey={step}
      action={
        <span className="flex items-center gap-3">
          <button type="button" className={btnGhost} onClick={signOut}>
            Sign out
          </button>
          <ThemeToggle />
        </span>
      }
    >
      {card[step]}
    </StepFrame>
  );
}

const option =
  "flex w-full items-center gap-4 rounded-xl border border-border bg-background p-4 text-left transition-colors duration-150 outline-none hover:border-muted/50 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring";

function Badge({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span
      className={`flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface ${tone}`}
    >
      {children}
    </span>
  );
}
