// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const loadClerkUIScript = vi.fn();
vi.mock("@clerk/nextjs", () => ({ ClerkProvider: () => null }));
vi.mock("@clerk/shared/loadClerkJsScript", () => ({ loadClerkUIScript: () => loadClerkUIScript() }));
const { ClerkUIOnDemand } = await import("./clerk");

const real = { openModal: vi.fn(), closeModal: vi.fn(), updateProps: vi.fn() };
const ctor = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  loadClerkUIScript.mockResolvedValue(null);
  window.__internal_ClerkUICtor = class {
    constructor(...args: unknown[]) {
      ctor(...args);
    }
    ensureMounted = async () => real;
  } as never;
});
const make = () => new ClerkUIOnDemand("clerk" as never, "env" as never, {} as never, "modules" as never);

it("downloads nothing for the prop updates Clerk sends on every page", async () => {
  (await make().ensureMounted()).updateProps({});
  expect(loadClerkUIScript).not.toHaveBeenCalled();
});

it("downloads Clerk's UI once to open its CAPTCHA, then hands over to it", async () => {
  const ui = make();
  await (await ui.ensureMounted()).openModal("blankCaptcha", {});
  expect(ctor).toHaveBeenCalledWith("clerk", "env", {}, "modules");
  expect(real.openModal).toHaveBeenCalledWith("blankCaptcha", {});

  (await ui.ensureMounted()).closeModal("blankCaptcha");
  expect(real.closeModal).toHaveBeenCalledOnce();
  expect(loadClerkUIScript).toHaveBeenCalledOnce();
});

it("can try again after a failed download", async () => {
  const ui = make();
  loadClerkUIScript.mockRejectedValueOnce(new Error("offline"));
  await expect((await ui.ensureMounted()).openModal("blankCaptcha")).rejects.toThrow("offline");
  await (await ui.ensureMounted()).openModal("blankCaptcha");
  expect(real.openModal).toHaveBeenCalledOnce();
});
