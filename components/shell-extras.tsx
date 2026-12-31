"use client";

import { usePathname } from "next/navigation";
import { lazy, Suspense } from "react";
import { isAuthPath } from "@/lib/auth-paths";

const Feedback = lazy(() => import("./kit").then((m) => ({ default: m.Feedback })));

/** Toasts and confirm dialogs, everywhere but the auth pages: they use neither, and the kit brings the animation library. */
export function ShellExtras() {
  if (isAuthPath(usePathname())) return null;
  return (
    <Suspense fallback={null}>
      <Feedback />
    </Suspense>
  );
}
