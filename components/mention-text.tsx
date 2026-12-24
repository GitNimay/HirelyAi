import Link from "@/components/link";
import { linkIcon, shortLink } from "@/lib/links";
import { splitMentions } from "@/lib/mentions";
import { cn } from "@/lib/utils";

/** A site's logo. The white tile keeps black-on-transparent logos (GitHub's) visible on the dark theme. */
export function SiteIcon({ url, className }: { url: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny logo from our own /api/link
    <img src={linkIcon(url)} alt="" loading="lazy" className={cn("rounded-[3px] bg-white object-contain", className)} />
  );
}

/** What members link to: opens in a new tab, tells the site nothing about us and search engines not to count it. */
export const outbound = { target: "_blank", rel: "noopener noreferrer nofollow ugc" };

/**
 * Post or comment text with @handles linked to profiles (they're notified too: lib/notification-events.ts), and web
 * links shown as the site's logo and a short address.
 */
export function MentionText({ text }: { text: string }) {
  return splitMentions(text).map((p, i) =>
    p.t === "mention" ? (
      <Link key={i} href={`/in/${p.handle}`} className="text-link hover:underline">
        {p.text}
      </Link>
    ) : p.t === "link" ? (
      <a key={i} href={p.url} title={p.url} {...outbound} className="text-link hover:underline">
        {/* The logo stays with the first letter, so a line never ends between the two */}
        <span className="whitespace-nowrap">
          <SiteIcon url={p.url} className="mr-1 inline-block size-[1.05em] align-[-0.17em]" />
          {shortLink(p.url)[0]}
        </span>
        {shortLink(p.url).slice(1)}
      </a>
    ) : (
      p.text
    ),
  );
}
