import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Feed } from "@/components/feed";
import { getFeed, getFollowingIds } from "@/lib/feed";
import { signedIn } from "@/lib/profile";

export const metadata = { title: "Home | Hirely AI" };

export default async function HomePage({ searchParams }: PageProps<"/dashboard">) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const tab = (await searchParams).tab === "following" ? "following" : "for-you";
  const [session, initial, followingIds] = await Promise.all([
    signedIn(),
    getFeed(userId, tab),
    getFollowingIds(userId),
  ]);
  if (!session) redirect("/sign-in");

  return <Feed viewer={session.me} initial={initial} initialTab={tab} followingIds={followingIds} />;
}
