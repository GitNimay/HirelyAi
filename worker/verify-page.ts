import { ACTION } from "../lib/human";
import type { LandingTheme } from "./landing-cache";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The scripts, styles and fonts a page's HTML asks for, so the verify page can fetch them ahead of time. */
export const assetsIn = (html: string) => [
  ...new Set(
    Array.from(
      html.matchAll(
        /(?:href|src)="((?:\/_next\/static\/|https:\/\/[^/"]+\/npm\/@clerk\/clerk-js)[^"]+\.(?:js|css|woff2))"/g,
      ),
      (m) => m[1],
    ),
  ),
];

/** Fetches files at idle priority. Valid in the head or after the page, so they can be sent late. */
export const prefetchLinks = (files: string[]) =>
  files
    .map(
      (u) =>
        `<link rel="prefetch" href="${esc(u)}" as="${u.endsWith(".js") ? "script" : u.endsWith(".css") ? "style" : "font"}" crossorigin>`,
    )
    .join("\n");

/**
 * "Verify you are human" (lib/human.ts), as one small page with no framework: it used to load React, Clerk and analytics
 * (about 1 MB) to show a checkbox. Shown at the gated address itself, so there is no redirect; passing reloads into the
 * real page. `warm` lists that page's files, fetched at idle priority while the check runs.
 */
export function verifyPage({
  sitekey,
  next,
  theme,
  warm = [],
}: {
  sitekey: string;
  next: string;
  theme: LandingTheme;
  warm?: string[];
}) {
  const font = warm.find((u) => u.endsWith(".woff2")); // the app's own Geist; optional, so text never waits or shifts
  return `<!DOCTYPE html>
<html lang="en"${theme === "none" ? "" : ` data-theme="${theme}"`}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Verify you are human | Hirely AI</title>
<link rel="icon" href="/logo-light.png" media="(prefers-color-scheme: light)">
<link rel="icon" href="/logo-dark.png" media="(prefers-color-scheme: dark)">
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstile" async></script>
${prefetchLinks(warm)}
<style>
/* Colors from app/globals.css */
:root{color-scheme:dark;--bg:#161616;--fg:#ededed;--muted:#a1a1a1;--danger:#ff6166;--ring:#3b82f6}
:root[data-theme=light]{color-scheme:light;--bg:#f7f7f4;--fg:#1c1c19;--muted:#65655f;--danger:#d93036;--ring:#2563eb}
@media (prefers-color-scheme:light){:root:not([data-theme=dark]){color-scheme:light;--bg:#f7f7f4;--fg:#1c1c19;--muted:#65655f;--danger:#d93036;--ring:#2563eb}}
${font ? `@font-face{font-family:Geist;src:url("${font}");font-weight:100 900;font-display:optional}` : ""}
*{box-sizing:border-box;margin:0}
body{display:grid;place-items:center;min-height:100dvh;padding:2rem 1rem;background:var(--bg);color:var(--fg);font:14px/20px Geist,ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{display:flex;flex-direction:column;align-items:center;width:100%;max-width:360px;text-align:center}
svg{opacity:.25}
h1{margin-top:24px;font-size:20px;line-height:28px;font-weight:400;text-wrap:balance}
p{margin-top:6px;color:var(--muted)}
#box{display:flex;justify-content:center;min-height:65px;margin-top:32px}
#error{min-height:20px;margin-top:12px;color:var(--danger)}
button{width:100%;height:40px;margin-top:8px;border:0;border-radius:6px;background:var(--bg);color:var(--fg);font:inherit;font-weight:500;box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--fg) 16%,transparent);cursor:pointer}
button:hover{box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--fg) 32%,transparent)}
button:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
</style>
</head>
<body>
<main data-sitekey="${esc(sitekey)}" data-next="${esc(next)}">
<svg width="36" height="36" viewBox="-41 -41 410 411" fill="currentColor" aria-hidden="true"><path d="M58 0H328V15L270 73H88L51 110H0V59L58 0Z"/><path d="M276 92H328V143L270 201H88L51 238H0V187L58 128H240L276 92Z"/><path d="M276 220H328V271L270 329H0V315L58 256H240L276 220Z"/></svg>
<h1>Verify you are human</h1>
<p>A quick check before you continue. This keeps bots away from Hirely AI.</p>
<div id="box"></div>
<div id="error" role="alert"></div>
<button type="button" id="retry" hidden>Try again</button>
<noscript><p>Turn on JavaScript to continue.</p></noscript>
</main>
<script>
(() => {
  const { sitekey, next } = document.querySelector("main").dataset;
  const error = document.getElementById("error"), retry = document.getElementById("retry");
  const show = (text) => { error.textContent = text; retry.hidden = !text; };
  // sessionStorage can throw (private mode, blocked storage); the check must still work without it
  const passedAt = (v) => { try { if (v === undefined) return Number(sessionStorage.getItem("human-at")); sessionStorage.setItem("human-at", v); } catch {} return 0; };
  let id;
  async function submit(token) {
    show("");
    // Passed moments ago but sent back here: the pass cookie isn't sticking, so don't loop
    if (Date.now() - passedAt() < 30000) return show("Your browser seems to block cookies for this site. Allow them, then try again.");
    const res = await fetch("/api/human", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    if (!res?.ok) return show("We couldn't verify you.");
    passedAt(String(Date.now()));
    if (location.pathname + location.search === next) location.reload();
    else location.replace(next);
  }
  // Tokens are single use. Only a click asks for a new one: an automatic reset would loop if the server keeps refusing
  retry.onclick = () => { show(""); passedAt("0"); if (id) turnstile.reset(id); else location.reload(); };
  window.onTurnstile = () => {
    id = turnstile.render("#box", {
      sitekey, action: "${ACTION}", theme: document.documentElement.dataset.theme || "auto", callback: submit,
      "error-callback": (code) => show("Verification failed (error " + code + "). Check your connection or try another browser."),
      "expired-callback": () => show("That took too long."),
    });
  };
  document.querySelector("script[src]").onerror = () => show("The check couldn't load. Check your connection or turn off your ad blocker.");
})();
</script>
</body>
</html>`;
}
