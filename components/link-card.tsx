"use client";

import { useEffect, useState } from "react";
import { linkHost, previewUrl, type LinkCard as Card } from "@/lib/links";
import { outbound, SiteIcon } from "./mention-text";
import { btnGhost, Icon, icons } from "./ui";

/** A link's preview: the page's image, its title, what it says about itself, and the site. */
export function LinkCard({ card, onRemove, disabled }: { card: Card; onRemove?: () => void; disabled?: boolean }) {
  return (
    <div className="relative mt-3">
      <a
        href={card.url}
        {...outbound}
        className="block overflow-hidden rounded-xl border border-border bg-surface transition-colors duration-150 hover:bg-surface-hover"
      >
        {card.image && (
          // Open Graph's own shape (1200x630), reserved before the image loads so the feed doesn't jump
          // eslint-disable-next-line @next/next/no-img-element -- our R2 copy, served by /api/link
          <img
            src={card.image}
            alt=""
            loading="lazy"
            decoding="async"
            className="aspect-[1.91/1] w-full bg-surface-hover object-cover"
          />
        )}
        <span className="block space-y-0.5 px-3 py-2.5">
          <span className="flex items-center gap-1.5 text-[13px] leading-[18px] text-muted">
            <SiteIcon url={card.url} className="size-4 shrink-0" />
            <span className="truncate">{linkHost(card.url)}</span>
          </span>
          <span className="line-clamp-2 break-words text-[15px] leading-5 font-medium">{card.title}</span>
          {card.description && (
            <span className="line-clamp-2 break-words text-[13px] leading-[18px] text-muted">{card.description}</span>
          )}
        </span>
      </a>
      {onRemove && (
        <button
          type="button"
          aria-label="Remove link preview"
          onClick={onRemove}
          disabled={disabled}
          className="press absolute right-2 top-2 flex min-h-10 min-w-10 items-center justify-center rounded-md bg-black/70 p-1.5 text-white hover:bg-black sm:min-h-0 sm:min-w-0"
        >
          <Icon d={icons.close} size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * The preview card of a draft: follows the first link in `body`, and can be removed. `saved` is the post being edited,
 * where a link without a card means its author removed it.
 */
export function useLinkDraft(body: string, saved?: { body: string; link: Card | null }) {
  const url = previewUrl(body);
  const [found, setFound] = useState<{ url: string; card: Card | null } | null>(
    saved?.link ? { url: saved.link.url, card: saved.link } : null,
  );
  const [removed, setRemoved] = useState(() => (saved && !saved.link ? previewUrl(saved.body) : null));
  const off = url === null || url === removed;
  const known = found?.url === url;

  useEffect(() => {
    if (off || known) return;
    const ctrl = new AbortController();
    // Once typing pauses, so "example.co" isn't fetched on the way to "example.com"
    const timer = setTimeout(async () => {
      let card: Card | null = null;
      try {
        const res = await fetch("/api/link", { method: "POST", body: JSON.stringify({ url }), signal: ctrl.signal });
        if (res.ok) card = ((await res.json()) as { card: Card | null }).card;
      } catch {} // no preview: the link in the text still works
      if (!ctrl.signal.aborted) setFound({ url, card });
    }, 500);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [url, off, known]);

  const card = !off && known ? found.card : null;
  return {
    url,
    card,
    loading: !off && !known,
    removed: url !== null && url === removed,
    remove: () => setRemoved(url),
    restore: () => setRemoved(null),
    /** What to send: also a link still loading (the server finishes the job), but not one known to have no preview. */
    link: off || (known && !card) ? undefined : url,
  };
}

export function LinkDraft({ draft, disabled }: { draft: ReturnType<typeof useLinkDraft>; disabled?: boolean }) {
  if (draft.card) return <LinkCard card={draft.card} onRemove={draft.remove} disabled={disabled} />;
  if (draft.loading)
    return (
      <p role="status" className="mt-3 flex items-center gap-1.5 text-[13px] text-muted">
        <Icon d={icons.link} size={14} /> Loading preview of {linkHost(draft.url!)}
      </p>
    );
  if (draft.removed)
    return (
      <button type="button" onClick={draft.restore} disabled={disabled} className={`${btnGhost} -ml-3 mt-2`}>
        <Icon d={icons.link} size={14} /> Show link preview
      </button>
    );
  return null;
}
