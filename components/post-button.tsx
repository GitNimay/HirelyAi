"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Modal } from "./kit";
import { btnLg, btnPrimary, Icon, icons } from "./ui";
import { cn } from "@/lib/utils";

const loadComposer = () => void import("./composer");

/** Same box as the composer's resting state, so the dialog doesn't jump while the chunk loads. */
function ComposerSlot() {
  return (
    <section aria-hidden className="flex gap-3 border-b border-border p-4 max-sm:px-4 max-sm:py-3">
      <div className="size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <textarea
          readOnly
          tabIndex={-1}
          rows={2}
          aria-hidden
          className="pointer-events-none w-full resize-none bg-transparent pt-2 text-sm leading-relaxed outline-none max-sm:pt-2.5 max-sm:[field-sizing:content]"
        />
        <div className="mt-2 h-10 sm:h-8" />
      </div>
    </section>
  );
}

const Composer = dynamic(() => import("./composer").then((m) => m.Composer), {
  ssr: false,
  loading: () => <ComposerSlot />,
});

/** Sidebar "Post" button: opens the composer in a dialog from any dashboard page. Full width with a label on xl, a round + on the slim rail. `compact` is a 32px "+ Post" pill for the phone top bar. */
export function PostButton({
  viewer,
  compact,
}: {
  viewer: { id: string; name: string; imageUrl?: string };
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Like X / Threads: a label on the wide rail, icon only on the slim one; always labeled in the phone bar */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={loadComposer}
        onFocus={loadComposer}
        aria-label="Create a post"
        title="Post"
        className={
          compact
            ? cn(btnPrimary, "h-8 max-sm:h-8 gap-1 rounded-full px-3")
            : `${btnPrimary} ${btnLg} w-full gap-2 px-0 text-sm font-medium xl:px-4`
        }
      >
        <Icon d={icons.plus} size={compact ? 16 : 18} />
        <span className={compact ? undefined : "hidden xl:inline"}>{compact ? "Post" : "Write a post"}</span>
      </button>
      {open && (
        <Modal title="Create a post" onClose={() => setOpen(false)}>
          <Composer
            viewer={viewer}
            onPosted={(p) => {
              setOpen(false);
              window.dispatchEvent(new CustomEvent("posted", { detail: p }));
            }}
          />
        </Modal>
      )}
    </>
  );
}
