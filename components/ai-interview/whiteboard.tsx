"use client";

import "@excalidraw/excalidraw/index.css";
import { Excalidraw, exportToBlob } from "@excalidraw/excalidraw";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import type { BoardElement } from "@/lib/ai-interview/workspace";
import type { RoomSocket } from "./candidate";
import { Icon, icons } from "../ui";

// Follows the site theme (data-theme on <html>, else the OS). Local so the editor chunk doesn't pull this file.
const dark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : !matchMedia("(prefers-color-scheme: light)").matches;
};
const onTheme = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const useDark = () => useSyncExternalStore(onTheme, dark, () => true);

type ExEl = {
  id: string;
  type: string;
  isDeleted?: boolean;
  text?: string;
  containerId?: string | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  points?: readonly (readonly [number, number])[];
  version?: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
type ExApi = { getSceneElements(): readonly ExEl[]; getFiles(): Record<string, unknown> };

/** Excalidraw elements → the fields the room's scene parser needs. */
const toBoard = (els: readonly ExEl[]): BoardElement[] =>
  els
    .filter((e) => !e.isDeleted)
    .map((e) => ({
      id: e.id,
      type: e.type,
      ...(e.text !== undefined && { text: e.text }),
      containerId: e.containerId ?? null,
      start: e.startBinding?.elementId ?? null,
      end: e.endBinding?.elementId ?? null,
      // Arrow endpoints in scene coordinates, so arrows that weren't snapped to a box still count as connections
      ...(e.points?.length && {
        p1: [Math.round(e.x + e.points[0][0]), Math.round(e.y + e.points[0][1])] as [number, number],
        p2: [Math.round(e.x + e.points.at(-1)![0]), Math.round(e.y + e.points.at(-1)![1])] as [number, number],
      }),
      x: Math.round(e.x),
      y: Math.round(e.y),
      w: Math.round(e.width),
      h: Math.round(e.height),
    }));

/**
 * System design round: the prompt and requirements on top, an infinite Excalidraw canvas below. Scene changes go to
 * the room debounced (structure for the agent, raw elements for the replay); the room can ask for a PNG snapshot.
 */
export function Whiteboard({
  socket,
  design,
  initial,
  onSnapshot,
  bare,
}: {
  socket: RoomSocket;
  design: { id: string; title: string; prompt: string; requirements: string[] };
  initial: unknown[];
  onSnapshot: (fn: (id: string) => void) => void;
  /** The prompt is shown elsewhere (the room's side panel): canvas only. */
  bare?: boolean;
}) {
  const isDark = useDark();
  const api = useRef<ExApi | null>(null);
  const timer = useRef(0);
  // id → version for elements that aren't deleted. Pointer moves that don't bump a version leave it untouched.
  const versions = useRef(new Map<string, number>());
  const pending = useRef<readonly ExEl[]>([]);
  const unsent = useRef(false);
  const push = () => {
    unsent.current = false;
    const live = pending.current.filter((e) => !e.isDeleted);
    socket.send({ t: "board", design: design.id, elements: toBoard(live), raw: live });
  };
  // A reload or closed tab doesn't wait for the debounce
  const flush = useEffectEvent(() => unsent.current && push());
  useEffect(() => {
    const onUnload = () => void flush();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  useEffect(() => {
    onSnapshot(async (id) => {
      const a = api.current;
      if (!a) return socket.send({ t: "snapshot", id, png: null });
      const blob = await exportToBlob({
        elements: a.getSceneElements() as never,
        files: a.getFiles() as never,
        mimeType: "image/png",
        maxWidthOrHeight: 1600,
        appState: { exportBackground: true, viewBackgroundColor: "#ffffff" } as never,
      }).catch(() => null);
      if (!blob) return socket.send({ t: "snapshot", id, png: null });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      socket.send({ t: "snapshot", id, png: btoa(bin) });
    });
    return () => clearTimeout(timer.current);
  }, [onSnapshot, socket]);

  /**
   * Excalidraw calls onChange on every render, selection and hover too. Only a real edit (an element's version
   * changes) restarts the debounce; otherwise constant re-renders would keep postponing the send forever.
   */
  function change(els: readonly ExEl[]) {
    const seen = versions.current;
    let n = 0;
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (e.isDeleted) continue;
      if (seen.get(e.id) !== (e.version ?? 0)) {
        n = -1;
        break;
      }
      n++;
    }
    if (n === seen.size) return;
    seen.clear();
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (!e.isDeleted) seen.set(e.id, e.version ?? 0);
    }
    pending.current = els;
    clearTimeout(timer.current);
    unsent.current = true;
    timer.current = window.setTimeout(push, 1200);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <section className={`shrink-0 space-y-1 border-b border-border px-4 py-3 text-sm ${bare ? "hidden" : ""}`}>
        <h2 className="font-medium">{design.title}</h2>
        {design.prompt && <p className="text-muted">{design.prompt}</p>}
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {design.requirements.map((r) => (
            <li key={r} className="flex items-center gap-1">
              <Icon d={icons.check} size={12} />
              {r}
            </li>
          ))}
        </ul>
      </section>
      <div className="min-h-0 flex-1">
        <Excalidraw
          excalidrawAPI={(a) => void (api.current = a as unknown as ExApi)}
          initialData={{
            elements: initial as never,
            appState: { viewBackgroundColor: isDark ? "#121212" : "#ffffff" },
          }}
          theme={isDark ? "dark" : "light"}
          onChange={(els) => change(els as unknown as readonly ExEl[])}
          UIOptions={{
            canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false },
          }}
        />
      </div>
    </div>
  );
}
