// Pixel heart, one cell per "X"; each cell is drawn a bit smaller than its slot so the gaps read as a bitmap
const HEART = [".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."];
const cells = HEART.flatMap((row, y) => [...row].flatMap((c, x) => (c === "X" ? [[x, y]] : [])));

/** Tiny "made by Nimesh ♥" signature: name links to n1m35h.in with a soft underline, then a bitmap heart. */
export function MadeBy({ className = "", size = "text-xs" }: { className?: string; size?: string }) {
  return (
    <p className={`${size} text-muted ${className}`}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        made by
        <a
          href="https://www.n1m35h.in/"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-sm border-b border-border px-0.5 text-foreground outline-none transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring"
        >
          Nimesh
        </a>
        <svg
          viewBox="0 0 7 6"
          aria-label="with love"
          role="img"
          className="h-3 w-3.5 text-sky-400"
          shapeRendering="crispEdges"
        >
          {cells.map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x + 0.1} y={y + 0.1} width={0.8} height={0.8} fill="currentColor" />
          ))}
        </svg>
      </span>
    </p>
  );
}
