"use client";

import dynamic from "next/dynamic";

// Tour only opens itself when mounted (nothing else calls it), so members who already finished it never download it.
const Tour = dynamic(() => import("./tour").then((m) => m.Tour), { ssr: false });

export function TourLoader() {
  return <Tour auto />;
}
