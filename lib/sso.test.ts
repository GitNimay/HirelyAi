import { beforeEach, describe, expect, it, vi } from "vitest";
import { attemptGone, ssoSignIn, ssoSignUp } from "./sso";

const params = { strategy: "oauth_google", redirectUrl: "/dashboard", redirectCallbackUrl: "/sso-callback" } as const;
const ok = { error: null };
const gone = { error: { errors: [{ code: "resource_not_found" }] } };
const fake = (id?: string) => ({ id, create: vi.fn(async () => ok), sso: vi.fn(async () => ok) });
type SignIn = Parameters<typeof ssoSignIn>[0];
type SignUp = Parameters<typeof ssoSignUp>[0];

beforeEach(() => vi.stubGlobal("location", { origin: "https://hire.test" }));

describe("ssoSignIn", () => {
  it("goes straight to the provider on a clean start", async () => {
    const s = fake();
    await ssoSignIn(s as unknown as SignIn, params);
    expect(s.create).not.toHaveBeenCalled();
    expect(s.sso).toHaveBeenCalledWith(params);
  });

  it("replaces a leftover attempt first, or sso() would do nothing", async () => {
    const s = fake("sia_old");
    await ssoSignIn(s as unknown as SignIn, params);
    expect(s.create).toHaveBeenCalledWith({
      strategy: "oauth_google",
      redirectUrl: "https://hire.test/sso-callback",
      actionCompleteRedirectUrl: "https://hire.test/dashboard",
    });
    expect(s.sso).toHaveBeenCalledOnce();
  });
});

describe("ssoSignUp", () => {
  it("starts over once when Clerk dropped the old attempt", async () => {
    const s = fake("sua_old");
    s.sso.mockResolvedValueOnce(gone as never);
    expect(await ssoSignUp(s as unknown as SignUp, params)).toEqual(ok);
    expect(s.create).toHaveBeenCalledOnce();
    expect(s.sso).toHaveBeenCalledTimes(2);
  });

  it("reports any other error, and a second failure, without looping", async () => {
    const s = fake();
    const denied = { error: { errors: [{ code: "captcha_missing_token" }] } };
    s.sso.mockResolvedValueOnce(denied as never);
    expect(await ssoSignUp(s as unknown as SignUp, params)).toBe(denied);
    expect(s.create).not.toHaveBeenCalled();

    s.sso.mockResolvedValue(gone as never);
    expect(await ssoSignUp(s as unknown as SignUp, params)).toBe(gone);
    expect(s.sso).toHaveBeenCalledTimes(3);
  });
});

it("attemptGone reads both of Clerk's error shapes", () => {
  expect(attemptGone({ code: "client_state_invalid" })).toBe(true);
  expect(attemptGone({ errors: [{ code: "signed_out" }] })).toBe(true);
  expect(attemptGone(new Error("network"))).toBe(false);
  expect(attemptGone(null)).toBe(false);
});
