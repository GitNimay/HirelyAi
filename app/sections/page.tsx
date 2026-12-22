import { CompanyHeader } from "@/components/company";
import { Feed } from "@/components/feed";
import { Jobs } from "@/components/jobs";
import { Network } from "@/components/network";
import { Notifications } from "@/components/notifications";
import { ProfileHeader } from "@/components/profile";
import { Code } from "./code";

export const metadata = { title: "Hirely AI", robots: { index: false } };

/**
 * Not a page anyone opens: <Prefetch> (components/prefetch.tsx) reads it in the background once the app is idle.
 * Naming a client component makes the browser load its code, so the first visit to each section finds it there
 * instead of showing a skeleton while it downloads.
 */
export default function Sections() {
  return <Code of={[Feed, Jobs, Network, Notifications, ProfileHeader, CompanyHeader]} />;
}
