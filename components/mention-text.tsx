import Link from "@/components/link";
import { splitMentions } from "@/lib/mentions";

/** Post or comment text with @handles linked to profiles (they're notified too: lib/notification-events.ts). */
export function MentionText({ text }: { text: string }) {
  return splitMentions(text).map((p, i) =>
    p.t === "mention" ? (
      <Link key={i} href={`/in/${p.handle}`} className="text-link hover:underline">
        {p.text}
      </Link>
    ) : (
      p.text
    ),
  );
}
