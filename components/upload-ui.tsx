"use client";

import { motion, useSpring } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cropImage } from "@/lib/crop-image";
import { MAX_PICK_IMAGE_BYTES } from "@/lib/media";
import { PROFILE_IMAGE_TYPES } from "@/lib/profile-fields";
import { cn } from "@/lib/utils";
import { Upload } from "./upload";

/** The uploads a component started and hasn't handed on: canceled, and their files deleted, when it goes away. */
export function useOwnUploads() {
  const [own] = useState(() => new Set<Upload>());
  useEffect(
    () => () => {
      own.forEach((u) => u.cancel());
      own.clear();
    },
    [own],
  );
  return own;
}

/** X's little progress ring over a preview while its file goes up. A failed one becomes a "Try again" button. */
export function UploadRing({ upload, className }: { upload: Upload; className?: string }) {
  const status = useSyncExternalStore(
    upload.subscribe,
    () => upload.status,
    () => upload.status,
  );
  // Progress arrives in steps; the spring turns them into one continuous sweep, without re-rendering
  const pathLength = useSpring(upload.progress, { stiffness: 140, damping: 28 });
  if (status === "done") return null;
  if (status === "failed")
    return (
      <button
        type="button"
        onClick={upload.retry}
        title={upload.error}
        className={cn(
          "press absolute flex h-6 min-h-10 items-center gap-1 rounded-md bg-black/70 px-2 text-xs font-medium text-white hover:bg-black sm:min-h-0",
          className,
        )}
      >
        Try again
      </button>
    );
  return (
    <span
      role="progressbar"
      aria-label="Uploading"
      className={cn("pointer-events-none absolute rounded-full bg-black/70 p-1 text-white", className)}
    >
      <svg viewBox="0 0 20 20" className="size-5 -rotate-90" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="10" cy="10" r="8" className="opacity-30" />
        <motion.circle cx="10" cy="10" r="8" strokeLinecap="round" style={{ pathLength }} />
      </svg>
    </span>
  );
}

/**
 * One image of a profile or company page (avatar, logo, cover): cropped to `size` and uploading from the moment it is
 * picked, so saving the form rarely has to wait for it.
 */
export function useImageUpload(
  kind: "profile" | "company",
  size: { w: number; h: number },
  onError: (message: string) => void,
) {
  const own = useOwnUploads();
  const [upload, setUpload] = useState<Upload | null>(null);
  function clear() {
    own.forEach((u) => u.cancel());
    own.clear();
    setUpload(null);
  }
  return {
    upload,
    clear,
    /** True once the image is cropped and on its way. */
    async pick(file: File | undefined) {
      if (!file) return false;
      onError("");
      if (!PROFILE_IMAGE_TYPES.includes(file.type)) return (onError("Use a JPEG, PNG or WebP image"), false);
      if (file.size > MAX_PICK_IMAGE_BYTES)
        return (onError(`That image is too large (max ${MAX_PICK_IMAGE_BYTES / 1024 / 1024} MB)`), false);
      try {
        const next = new Upload(await cropImage(file, size.w, size.h), kind);
        clear();
        own.add(next);
        setUpload(next);
        return true;
      } catch (e) {
        onError(e instanceof Error && e.message ? e.message : "Couldn't process that image");
        return false;
      }
    },
    /** The form was saved with it: the file now belongs to the page. */
    keep: () => own.clear(),
  };
}
