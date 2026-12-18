import { describe, expect, it } from "vitest";
import { anonymousLanding } from "@/worker/landing-cache";

describe("anonymousLanding", () => {
  it("treats a first visit as anonymous, system theme", () => {
    expect(anonymousLanding(null)).toEqual({ theme: "none" });
    expect(anonymousLanding("")).toEqual({ theme: "none" });
  });

  it("keeps theme and analytics cookies anonymous and keys the theme", () => {
    expect(anonymousLanding("theme=dark")).toEqual({ theme: "dark" });
    expect(anonymousLanding("analytics=off")).toEqual({ theme: "none" });
    expect(anonymousLanding("analytics=on; theme=light")).toEqual({ theme: "light" });
    expect(anonymousLanding("theme=system")).toEqual({ theme: "none" });
  });

  it("rejects Clerk session cookies, including the publishable-key suffix", () => {
    expect(anonymousLanding("__session=jwt")).toBeNull();
    expect(anonymousLanding("__session_abc123=jwt")).toBeNull();
    expect(anonymousLanding("__client_uat=1710000000")).toBeNull();
    expect(anonymousLanding("__client_uat_abc123=1710000000")).toBeNull();
    expect(anonymousLanding("theme=dark; __session_abc=jwt")).toBeNull();
    expect(anonymousLanding("__client_uat=0; __session=jwt")).toBeNull();
  });

  it("treats Clerk's signed-out marker, PostHog and the human pass as anonymous", () => {
    expect(anonymousLanding("__client_uat=0")).toEqual({ theme: "none" });
    expect(anonymousLanding("__client_uat_abc123=0; theme=dark")).toEqual({ theme: "dark" });
    expect(anonymousLanding("ph_phc_key_posthog=%7B%7D")).toEqual({ theme: "none" });
    expect(anonymousLanding("__Host-human=1.abc")).toEqual({ theme: "none" });
  });

  it("rejects cookies that are not known to be safe", () => {
    expect(anonymousLanding("theme=light; iv=abc")).toBeNull();
    expect(anonymousLanding("__clerk_db_jwt=x")).toBeNull();
  });
});
