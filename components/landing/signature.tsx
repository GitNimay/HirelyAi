"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";

// Shader code stays out of the landing bundle until the footer is near.
const Heatmap = lazy(() => import("@paper-design/shaders-react").then((m) => ({ default: m.Heatmap })));

// Same paths as LogoMark (components/hero-logo.tsx), in its 328x329 box.
const MARK = [
  "M58 0H328V15L270 73H88L51 110H0V59L58 0Z",
  "M276 92H328V143L270 201H88L51 238H0V187L58 128H240L276 92Z",
  "M276 220H328V271L270 329H0V315L58 256H240L276 220Z",
];
const NAME = "Hirely AI";

// Lockup width / height in Geist, so the space is reserved before the image exists (no layout shift).
const RATIO = 4.72;
const SHOWN = 0.62; // only the top 62% shows: the lockup runs off the bottom of the page

/* Paint mark + name black on transparent, in the page font, as the heatmap's source image.
   It must be dark: the shader draws the image on white and reads dark pixels as the shape. */
async function drawLockup() {
  const family = getComputedStyle(document.body).fontFamily;
  const F = 600;
  const font = `400 ${F}px ${family}`;
  // A font that fails to load (offline, blocked) must not cost the signature: draw with whatever face is there
  await document.fonts.load(font, NAME).catch(() => {});
  const ctx = document.createElement("canvas").getContext("2d")!;
  const setFont = () => {
    ctx.font = font;
    ctx.letterSpacing = `${-0.05 * F}px`;
  };
  setFont();
  const m = ctx.measureText(NAME);
  const asc = m.actualBoundingBoxAscent;
  const textW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const L = asc; // mark as tall as the capitals
  const gap = 0.12 * F;
  const W = Math.ceil(L + gap + textW);
  const H = Math.ceil(asc + m.actualBoundingBoxDescent);

  const c = ctx.canvas;
  c.width = W;
  c.height = H;
  setFont(); // resizing resets context state
  ctx.fillStyle = "#000";
  ctx.save();
  ctx.scale(L / 329, L / 329);
  for (const d of MARK) ctx.fill(new Path2D(d));
  ctx.restore();
  ctx.fillText(NAME, L + gap + m.actualBoundingBoxLeft, asc);
  return { src: c.toDataURL("image/png"), ratio: W / H };
}

/* The shader's zoom that makes the lockup fill its box (to 96%). Paper's heatmap pads its source to
   (long side 1000) + 750px, then samples the middle 1000/1750 of that in both axes, so the shape only fills
   ~40% of the box's height at 1. `r` is the lockup's aspect ratio (> 1). */
function shaderScale(r: number) {
  const ih = 1000 / r; // image height in the padded source
  const pa = 1750 / (ih + 750); // padded source aspect
  const byHeight = ((1000 / 1750) * (ih + 750)) / ih;
  return 0.96 * Math.min(byHeight, r / pa);
}

/* Closing brand signature under the footer: mark + name on one line, run through Paper's heatmap shader, edge to
   edge. The same picture at every width, phones included. Perf: nothing loads or runs until the footer is within ~1 screen; image prep waits for an idle frame;
   the canvas renders at 1x with a pixel cap; ShaderMount already pauses its loop when offscreen. */
export function Signature() {
  const ref = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<{ src: string; ratio: number } | null>(null);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        setStill(matchMedia("(prefers-reduced-motion: reduce)").matches);
        const run = () => drawLockup().then(setImg, () => {});
        if ("requestIdleCallback" in window) requestIdleCallback(run, { timeout: 1500 });
        else setTimeout(run, 0);
      },
      { rootMargin: "100% 0px" },
    );
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);

  const ratio = img?.ratio ?? RATIO;
  return (
    <div
      ref={ref}
      role="img"
      aria-label={NAME}
      className="mt-[clamp(48px,8vw,128px)] overflow-hidden px-[1vw]"
      style={{ aspectRatio: ratio / SHOWN }}
    >
      {img && (
        <Suspense>
          <Heatmap
            image={img.src}
            style={{ aspectRatio: img.ratio }}
            className="w-full"
            colorBack="#00000000"
            innerGlow={0.25}
            outerGlow={0}
            angle={30}
            speed={still ? 0 : 0.4}
            scale={shaderScale(img.ratio)}
            minPixelRatio={1}
            maxPixelCount={1600 * 400}
          />
        </Suspense>
      )}
    </div>
  );
}
