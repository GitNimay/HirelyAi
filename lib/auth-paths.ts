/** Signed-out screens kept light: no toasts, no PostHog bundle (components/shell-extras.tsx, components/analytics.tsx). */
export const isAuthPath = (path: string) => /^\/(sign-in|sign-up|sso-callback)(\/|$)/.test(path);
