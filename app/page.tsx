import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { preload } from "react-dom";
import { Landing } from "@/components/landing";

const HERO_LIGHT = "/landing/hero-clouds.webp";
const HERO_DARK = "/landing/hero-clouds-dark.webp";

export default async function Home() {
  // Everyone gets the landing page; signed-in visitors see "Dashboard" in place of the sign-up prompts
  const [{ userId }, theme] = await Promise.all([auth(), cookies().then((jar) => jar.get("theme")?.value)]);
  // The hero paints this full-bleed. One file when the theme cookie is set; both, media-gated, when it follows the OS.
  if (theme === "light") preload(HERO_LIGHT, { as: "image", fetchPriority: "high" });
  else if (theme === "dark") preload(HERO_DARK, { as: "image", fetchPriority: "high" });
  else {
    preload(HERO_LIGHT, { as: "image", fetchPriority: "high", media: "(prefers-color-scheme: light)" });
    preload(HERO_DARK, { as: "image", fetchPriority: "high", media: "(prefers-color-scheme: dark)" });
  }
  return <Landing signedIn={!!userId} />;
}
