"use client";

// exportToSvg inlines most paint, but text metrics still follow this sheet. Kept so the SVG matches the old chunk.
import "@excalidraw/excalidraw/index.css";
import { exportToSvg } from "@excalidraw/excalidraw";
import { useEffect, useRef, useState } from "react";

/**
 * The whiteboard as the candidate left it, as a static picture (SVG on white, like a screenshot): crisp on screen and
 * in the printed PDF, and nothing to scroll or zoom by accident.
 */
export function BoardSnapshot({ elements }: { elements: unknown[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    exportToSvg({
      elements: elements as never,
      files: null,
      exportPadding: 24,
      appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false } as never,
    })
      .then((svg: SVGSVGElement) => {
        if (!live || !box.current) return;
        svg.removeAttribute("width");
        svg.removeAttribute("height");
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "Final whiteboard");
        svg.style.cssText = "display:block;width:100%;height:auto;max-height:20rem";
        box.current.replaceChildren(svg);
      })
      .catch(() => live && setFailed(true));
    return () => void (live = false);
  }, [elements]);
  return failed ? <p className="p-4 text-sm text-muted">The whiteboard couldn&apos;t be drawn.</p> : <div ref={box} />;
}
