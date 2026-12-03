/** Theme the landing HTML was rendered with. `none` follows the OS (no `data-theme`). */
export type LandingTheme = "light" | "dark" | "none";

// Signed-out visitors still carry these, and none of them change the landing HTML (PostHog's ph_* persistence and the
// human-check pass are read elsewhere). Anything else (a Clerk session, or a name we don't know is safe) is not anonymous.
const PUBLIC_COOKIES = new Set(["theme", "analytics", "__Host-human", "human"]);
const isPublic = (name: string) => PUBLIC_COOKIES.has(name) || name.startsWith("ph_");

/**
 * Shared landing cache only for requests with no Clerk session cookie.
 * `__session` and `__client_uat` include the publishable-key suffix (`__session_<hash>`).
 * Returns null when the response must not be served from, or stored in, that cache.
 */
export function anonymousLanding(cookie: string | null): { theme: LandingTheme } | null {
  if (!cookie) return { theme: "none" };
  let theme: LandingTheme = "none";
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    if (!name) continue;
    const value = eq === -1 ? "" : part.slice(eq + 1).trim();
    // __client_uat=0 is Clerk's explicit "signed out" marker (every visitor who loaded clerk-js has one); any other value
    // means a session may exist, and __session always does
    if (name.startsWith("__client_uat") && value === "0") continue;
    if (!isPublic(name)) return null;
    if (name === "theme") theme = value === "light" || value === "dark" ? value : "none";
  }
  return { theme };
}
