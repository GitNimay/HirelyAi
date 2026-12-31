import type { OAuthStrategy, SignInFutureResource, SignUpFutureResource } from "@clerk/nextjs/types";

type Sso = { strategy: OAuthStrategy; redirectUrl: string; redirectCallbackUrl: string };

/** Clerk no longer has the attempt this tab remembers: it was logged out, finished or replaced in the meantime. */
export function attemptGone(e: unknown) {
  const err = e as { code?: string; errors?: { code?: string }[] } | null;
  return /^(signed_out|resource_not_found|client_state_invalid)$/.test(err?.errors?.[0]?.code ?? err?.code ?? "");
}

/**
 * Social sign-in that always starts clean. Attempts outlive a log out, and with one left over (say, an emailed code never
 * entered) Clerk's sso() returns without doing anything. Creating a new attempt first makes it go ahead.
 */
export async function ssoSignIn(signIn: Pick<SignInFutureResource, "id" | "create" | "sso">, params: Sso) {
  if (signIn.id) {
    const res = await signIn.create({
      strategy: params.strategy,
      redirectUrl: new URL(params.redirectCallbackUrl, location.origin).href,
      actionCompleteRedirectUrl: new URL(params.redirectUrl, location.origin).href,
    });
    if (res.error) return res;
  }
  return signIn.sso(params);
}

/** Social sign-up. sso() edits a leftover attempt when there is one, which fails if Clerk dropped it: then start over once. */
export async function ssoSignUp(signUp: Pick<SignUpFutureResource, "create" | "sso">, params: Sso) {
  const res = await signUp.sso(params);
  if (!res.error || !attemptGone(res.error)) return res;
  const fresh = await signUp.create({});
  return fresh.error ? fresh : signUp.sso(params);
}
