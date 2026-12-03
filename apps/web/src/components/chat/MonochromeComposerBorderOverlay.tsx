import { useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

interface MonochromeComposerBorderOverlayProps {
  /** True once the composer is docked in an active conversation (not Draft Hero). */
  readonly active: boolean;
}

const STROKE_WIDTH = 1.5;
const INITIAL_LINE_STROKE_WIDTH = 2;
const MAX_CORNER_RADIUS = 16;
const MORPH_DURATION_MS = 780;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Sweeps the Draft Hero horizontal line right, down, and clockwise into a closed 16px rounded frame. */
export function MonochromeComposerBorderOverlay({ active }: MonochromeComposerBorderOverlayProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const wasActiveRef = useRef(active);
  const pendingMorphRef = useRef(false);
  const lastDraftLineYRef = useRef<number | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks Draft Hero line Y and docked box size via observeResize
  useLayoutEffect(() => {
    const host = hostRef.current;
    const surface = host?.parentElement ?? null;

    if (!active) {
      wasActiveRef.current = false;
      pendingMorphRef.current = false;
      if (!surface) return;

      const measureDraftLine = () => {
        const footer = surface.querySelector<HTMLElement>('[data-chat-composer-footer="true"]');
        if (!footer) return;
        const surfaceRect = surface.getBoundingClientRect();
        const footerRect = footer.getBoundingClientRect();
        const relativeY = Math.round(footerRect.top - surfaceRect.top);
        if (relativeY > 0) {
          lastDraftLineYRef.current = relativeY;
        }
      };

      measureDraftLine();
      return observeResize([surface], measureDraftLine);
    }

    if (!wasActiveRef.current) {
      pendingMorphRef.current = true;
    }
    wasActiveRef.current = true;

    if (!surface) return;
    const measureSurface = () => {
      const rect = surface.getBoundingClientRect();
      const width = Math.round(rect.width * 2) / 2;
      const height = Math.round(rect.height * 2) / 2;
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    measureSurface();
    return observeResize([surface], measureSurface);
  }, [active]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative 60/120fps clockwise stroke-dash morph after docking
  useLayoutEffect(() => {
    if (!active || !pendingMorphRef.current || size.width <= 8 || size.height <= 8) {
      return;
    }
    const host = hostRef.current;
    const svg = svgRef.current;
    const path = pathRef.current;
    if (!host || !svg || !path) return;

    pendingMorphRef.current = false;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof window === "undefined") return;

    const inset = STROKE_WIDTH / 2;
    const r = Math.min(
      MAX_CORNER_RADIUS,
      (size.height - STROKE_WIDTH) / 2,
      (size.width - STROKE_WIDTH) / 2,
    );
    const topEdge = Math.max(0, size.width - 2 * inset - 2 * r);
    const sideEdge = Math.max(0, size.height - 2 * inset - 2 * r);
    const perimeter = 2 * topEdge + 2 * sideEdge + 2 * Math.PI * r;
    const totalPathLen = perimeter + topEdge;
    if (perimeter <= 0 || topEdge <= 0) return;

    const startY = Math.max(
      0,
      Math.min(size.height * 0.65, lastDraftLineYRef.current ?? Math.round(size.height * 0.5)),
    );
    const tailTarget = topEdge * 0.26;
    const headEnd = perimeter + tailTarget;

    const x0 = inset;
    const x1 = Math.max(inset, size.width - inset);
    const y0 = inset;
    const y1 = Math.max(inset, size.height - inset);
    const closedPathD = `M ${x0 + r} ${y0} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`;
    const morphPathD = `${closedPathD} H ${x1 - r}`;

    let rafId = 0;
    const startTime = performance.now();
    host.setAttribute("data-morphing", "true");
    path.setAttribute("d", morphPathD);

    const applyFrame = (p: number) => {
      const liftProgress = easeOutCubic(Math.min(1, p / 0.32));
      const currentY = startY * (1 - liftProgress);
      const tail = tailTarget * easeOutCubic(Math.min(1, p / 0.36));
      const head = topEdge + (headEnd - topEdge) * easeInOutCubic(p);
      const dashLen = Math.max(1, head - tail);
      const strokeW = INITIAL_LINE_STROKE_WIDTH + (STROKE_WIDTH - INITIAL_LINE_STROKE_WIDTH) * p;

      svg.style.transform = currentY > 0.1 ? `translate3d(0, ${currentY.toFixed(2)}px, 0)` : "";
      path.style.strokeWidth = `${strokeW.toFixed(2)}`;
      path.style.strokeDasharray = `${dashLen.toFixed(2)} ${totalPathLen.toFixed(2)}`;
      path.style.strokeDashoffset = `${(-tail).toFixed(2)}`;
    };

    const cleanup = () => {
      svg.style.transform = "";
      path.style.strokeWidth = "";
      path.style.strokeDasharray = "";
      path.style.strokeDashoffset = "";
      path.setAttribute("d", closedPathD);
      host.removeAttribute("data-morphing");
    };

    applyFrame(0);

    const tick = (now: number) => {
      const p = Math.min(1, (now - startTime) / MORPH_DURATION_MS);
      applyFrame(p);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        cleanup();
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      cleanup();
    };
  }, [active, size.height, size.width]);

  const { width, height } = size;
  const inset = STROKE_WIDTH / 2;
  const ready = active && width > STROKE_WIDTH * 2 && height > STROKE_WIDTH * 2;
  const r = ready
    ? Math.max(
        0,
        Math.min(MAX_CORNER_RADIUS, (height - STROKE_WIDTH) / 2, (width - STROKE_WIDTH) / 2),
      )
    : 0;
  const x0 = inset;
  const x1 = Math.max(inset, width - inset);
  const y0 = inset;
  const y1 = Math.max(inset, height - inset);

  const closedPathD = ready
    ? `M ${x0 + r} ${y0} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`
    : "";

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-custom-composer-border={active ? "active" : "idle"}
      className="mono-composer-border-overlay"
    >
      {ready ? (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          fill="none"
          className="mono-composer-border-svg"
        >
          <path ref={pathRef} d={closedPathD} className="mono-composer-border-path" />
        </svg>
      ) : null}
    </div>
  );
}
