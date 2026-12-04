import { auth } from "@clerk/nextjs/server";
import { NotificationSettings } from "@/components/notification-settings";
import { getPrefs } from "@/lib/notifications";
import { signedIn } from "@/lib/profile";

export const metadata = { title: "Notification settings | Hirely AI" };

export default async function NotificationSettingsPage() {
  const { userId } = await auth.protect();
  const [prefs, session] = await Promise.all([getPrefs(userId), signedIn()]);
  return <NotificationSettings initial={prefs} email={session?.account.email ?? ""} />;
}
