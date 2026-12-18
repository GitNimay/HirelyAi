import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The phone redesign must never reach tablets, desktops or the landing page. These guard the CSS side of that:
 * every rule for the phone shell's hooks lives inside a `width < 40rem` media query.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every style rule as { selector, at-rule preludes around it }. Enough CSS parsing for this file (no strings with braces). */
function rules(src: string) {
  const out: { selector: string; within: string[] }[] = [];
  const stack: string[] = [];
  let buf = "";
  for (const ch of src) {
    if (ch === "{") {
      const prelude = buf.trim();
      if (!prelude.startsWith("@") && !stack.some((p) => p.startsWith("@keyframes")))
        out.push({ selector: prelude, within: stack.filter((p) => p.startsWith("@")) });
      stack.push(prelude);
      buf = "";
    } else if (ch === "}") {
      stack.pop();
      buf = "";
    } else if (ch === ";") buf = "";
    else buf += ch;
  }
  return out;
}

// The class names and attribute the phone shell adds (components/phone-chrome.tsx, post-button.tsx, kit.tsx, auth.tsx)
const PHONE_HOOK = /\.app-bar|\.fab\b|dialog\.sheet|\.sheet-full|\.auth-sheet|\.auth-row|data-chrome/;

describe("phone-only CSS", () => {
  const phoneRules = rules(css).filter((r) => PHONE_HOOK.test(r.selector));

  it("finds the phone shell rules", () => {
    // app bar, page headers, FAB, sheets, auth entrance, reduced-motion / transparency fallbacks
    expect(phoneRules.length).toBeGreaterThanOrEqual(12);
  });

  it("scopes every one of them to phones (< 40rem), so tablets and desktops render as before", () => {
    const leaks = phoneRules.filter((r) => !r.within.some((p) => /width\s*<\s*40rem/.test(p)));
    expect(leaks.map((r) => r.selector)).toEqual([]);
  });

  it("only animates transform and opacity in the scroll-linked chrome (no layout per frame)", () => {
    const chromeBlock = css.slice(css.indexOf(".app-bar,"), css.indexOf(".fab:active"));
    const props = [...chromeBlock.matchAll(/transition:\s*([^;]+);/g)].flatMap((m) =>
      m[1].split(",").map((t) => t.trim().split(/\s+/)[0]),
    );
    expect(props.length).toBeGreaterThan(0);
    expect(props.every((p) => ["translate", "opacity", "scale"].includes(p))).toBe(true);
  });

  it("turns the motion off for people who ask for reduced motion", () => {
    const reduced = rules(css).filter((r) => r.within.some((p) => p.includes("prefers-reduced-motion")));
    for (const hook of [".app-bar", ".fab", "dialog.sheet", ".auth-sheet", ".auth-row"])
      expect(
        reduced.some((r) => r.selector.includes(hook)),
        hook,
      ).toBe(true);
  });
});

describe("landing page stays as it was", () => {
  it("keeps the demo video a centred card on phones (not a sheet)", () => {
    expect(read("components/demo-button.tsx")).toMatch(/<Modal title="Hirely AI demo".*\bcard\b/);
  });

  it("does not use any phone shell hook", () => {
    for (const f of ["header", "hero", "footer", "features", "faq"])
      expect(read(`components/landing/${f}.tsx`)).not.toMatch(/\b(app-bar|sheet|auth-row|auth-sheet)\b|className="fab/);
  });
});
