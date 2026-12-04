"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Modal } from "./kit";
import { btnLg, btnPrimary, Icon, icons } from "./ui";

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

/** Sidebar "Post" button: opens the composer in a dialog from any dashboard page. Full width with a label on xl, a round + on the slim rail. `fab` is the phones' floating compose button above the tab bar. */
export function PostButton({
  viewer,
  fab,
}: {
  viewer: { id: string; name: string; imageUrl?: string };
  fab?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Only where posting is the page's natural next step. Jobs, companies and settings have their own primary action,
  // and a second floating "+" there would read as "post a job" / "create a page" (or cover a form's submit button).
  if (fab && !/^\/dashboard(\/(network|notifications|post\/[^/]+))?$|^\/in\//.test(pathname)) return null;
  return (
    <>
      {/* Like X / Threads: a label on the wide rail, a round + on the slim rail and floating above the phone tab bar */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={loadComposer}
        onFocus={loadComposer}
        aria-label="Create a post"
        title="Post"
        className={
          fab
            ? "fab tx-primary fixed right-4 bottom-[calc(3.25rem+env(safe-area-inset-bottom)+1rem)] z-20 flex size-[3.25rem] items-center justify-center rounded-full shadow-(--shadow-pop) outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            : `${btnPrimary} ${btnLg} w-full gap-2 px-0 text-sm font-medium xl:px-4`
        }
      >
        <Icon d={icons.plus} size={fab ? 22 : 18} />
        {!fab && <span className="hidden xl:inline">Write a post</span>}
      </button>
      {open && (
        <Modal title="Create a post" full onClose={() => setOpen(false)}>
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
