"use client";

import { useClerk } from "@clerk/nextjs";

/** Log out with a full page load: Clerk's default is a client-side navigation, which leaves the old account's sign-in
 *  attempts in memory for the next person to trip over. */
export function useSignOut() {
  const { signOut } = useClerk();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full load on purpose, see above
  return () => signOut(() => window.location.assign("/"));
}
