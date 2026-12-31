"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { ErrorText } from "./ui";

type Turnstile = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  reset: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/**
 * A bare Turnstile widget for a form (the interview sign-in): `onToken` gets a fresh token, or "" when it expires.
 * The form sends the token with its own request and siteverify runs there. Tokens are single use: bump `reset` after a submit.
 */
export function TurnstileField({
  sitekey,
  action,
  onToken,
  reset,
}: {
  sitekey: string;
  action: string;
  onToken: (t: string) => void;
  reset: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (reset && id.current) window.turnstile?.reset(id.current);
  }, [reset]);

  function render() {
    if (!box.current || id.current || !window.turnstile) return;
    id.current = window.turnstile.render(box.current, {
      sitekey,
      action,
      theme: "auto",
      callback: (t: string) => (setError(""), onToken(t)),
      "expired-callback": () => onToken(""),
      "error-callback": (code: string) => (
        onToken(""),
        setError(`Verification failed (error ${code}). Check your connection or try another browser.`)
      ),
    });
  }

  return (
    <div>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={render}
      />
      <div ref={box} className="min-h-[65px]" />
      {error && <ErrorText className="mt-1">{error}</ErrorText>}
    </div>
  );
}
