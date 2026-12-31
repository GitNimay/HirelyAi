"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { loadClerkUIScript } from "@clerk/shared/loadClerkJsScript";
import type { ClerkUIConstructor, ClerkUIInstance, ComponentControls } from "@clerk/shared/ui";
import type { ReactNode } from "react";

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!;

/**
 * Clerk's prebuilt UI (about 260 KB) is only fetched if Clerk opens one of its own dialogs. Every form here is ours, but
 * the UI can't simply be switched off: Clerk shows suspicious visitors its CAPTCHA in that dialog, and without it they
 * could never sign in.
 */
export class ClerkUIOnDemand implements ClerkUIInstance {
  static version = "on-demand";
  version = "on-demand";
  private args: ConstructorParameters<ClerkUIConstructor>;
  private real?: Promise<ComponentControls>;
  constructor(...args: ConstructorParameters<ClerkUIConstructor>) {
    this.args = args;
  }
  private load() {
    return (this.real ??= loadClerkUIScript({ publishableKey })
      .then(() => new window.__internal_ClerkUICtor!(...this.args).ensureMounted())
      .catch((e) => {
        this.real = undefined; // a failed download can be tried again
        throw e;
      }));
  }
  // Clerk "mounts" on every page load just to pass props along. Those are dropped (the real UI starts from the same
  // options); any other call, like opening the CAPTCHA, fetches the UI first. `then` must be missing: this gets awaited.
  private controls = new Proxy({} as ComponentControls, {
    get: (_, method: keyof ComponentControls | "then") => {
      if (method === "then") return undefined;
      if (method === "updateProps") return () => {};
      return async (...args: unknown[]) => ((await this.load())[method] as (...a: unknown[]) => unknown)(...args);
    },
  });
  ensureMounted = async () => this.real ?? this.controls;
}

export function AppClerkProvider({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider prefetchUI={false} ui={{ ClerkUI: ClerkUIOnDemand }}>
      {children}
    </ClerkProvider>
  );
}
