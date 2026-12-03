import { useLayoutEffect, useRef } from "react";

import { observeResize } from "~/lib/observeResize";

interface MonochromeComposerBorderOverlayProps {
  /** True once the composer is docked in an active conversation (not Draft Hero). */
  readonly active: boolean;
}

const STROKE_WIDTH = 1.5;
const INITIAL_LINE_STROKE_WIDTH = 2.2;
const MAX_CORNER_RADIUS = 16;
const MORPH_DURATION_MS = 860;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function buildGeometry(width: number, height: number) {
  const inset = STROKE_WIDTH / 2;
  const r = Math.max(
    0,
    Math.min(MAX_CORNER_RADIUS, (height - STROKE_WIDTH) / 2, (width - STROKE_WIDTH) / 2),
  );
  const x0 = inset;
  const x1 = Math.max(inset, width - inset);
  const y0 = inset;
  const y1 = Math.max(inset, height - inset);
  const topEdge = Math.max(0, x1 - x0 - 2 * r);
  const sideEdge = Math.max(0, y1 - y0 - 2 * r);
  const perimeter = 2 * topEdge + 2 * sideEdge + 2 * Math.PI * r;
  const closedPathD = `M ${x0 + r} ${y0} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`;
  const morphPathD = `${closedPathD} H ${x1 - r}`;
  return { r, topEdge, perimeter, totalPathLen: perimeter + topEdge, closedPathD, morphPathD };
}

/** Sweeps the Draft Hero horizontal line right, down, and clockwise into a closed 16px rounded frame. */
export function MonochromeComposerBorderOverlay({ active }: MonochromeComposerBorderOverlayProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const wasActiveRef = useRef(active);
  const lastDraftLineYRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- imperative DOM/rAF SVG stroke animation that must survive padding resize frames without React re-render cancellation
  useLayoutEffect(() => {
    const host = hostRef.current;
    const svg = svgRef.current;
    const path = pathRef.current;
    const surface = host?.parentElement ?? null;
    if (!host || !svg || !path || !surface) return;

    if (!active) {
      wasActiveRef.current = false;
      svg.style.display = "none";
      host.removeAttribute("data-morphing");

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

    const shouldMorph = !wasActiveRef.current;
    wasActiveRef.current = true;
    svg.style.display = "block";

    let isMorphing = false;
    let rafId = 0;

    const syncStaticClosedFrame = () => {
      if (isMorphing) return;
      const rect = surface.getBoundingClientRect();
      const width = Math.round(rect.width * 2) / 2;
      const height = Math.round(rect.height * 2) / 2;
      if (width <= STROKE_WIDTH * 2 || height <= STROKE_WIDTH * 2) return;
      const geom = buildGeometry(width, height);
      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.style.transform = "";
      path.setAttribute("d", geom.closedPathD);
      path.style.strokeWidth = "";
      path.style.strokeDasharray = "";
      path.style.strokeDashoffset = "";
    };

    const stopObserving = observeResize([surface], syncStaticClosedFrame);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (!shouldMorph || reducedMotion || typeof window === "undefined") {
      syncStaticClosedFrame();
      return stopObserving;
    }

    isMorphing = true;
    host.setAttribute("data-morphing", "true");
    const startTime = performance.now();

    const applyMorphFrame = (p: number) => {
      const rect = surface.getBoundingClientRect();
      const width = Math.round(rect.width * 2) / 2;
      const height = Math.round(rect.height * 2) / 2;
      if (width <= STROKE_WIDTH * 2 || height <= STROKE_WIDTH * 2) return;

      const geom = buildGeometry(width, height);
      if (geom.perimeter <= 0 || geom.topEdge <= 0) return;

      const startY = Math.max(
        0,
        Math.min(height * 0.65, lastDraftLineYRef.current ?? Math.round(height * 0.5)),
      );
      const liftProgress = easeOutCubic(Math.min(1, p / 0.28));
      const currentY = startY * (1 - liftProgress);

      const tailTarget = geom.topEdge * 0.36;
      const tail = tailTarget * easeOutCubic(Math.min(1, p / 0.34));
      const headEnd = geom.perimeter + tailTarget;
      const head = geom.topEdge + (headEnd - geom.topEdge) * easeInOutCubic(p);
      const dashLen = Math.max(1, head - tail);
      const strokeW = INITIAL_LINE_STROKE_WIDTH + (STROKE_WIDTH - INITIAL_LINE_STROKE_WIDTH) * p;

      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.style.transform = currentY > 0.1 ? `translate3d(0, ${currentY.toFixed(2)}px, 0)` : "";
      path.setAttribute("d", geom.morphPathD);
      path.style.strokeWidth = `${strokeW.toFixed(2)}`;
      path.style.strokeDasharray = `${dashLen.toFixed(2)} ${geom.totalPathLen.toFixed(2)}`;
      path.style.strokeDashoffset = `${(-tail).toFixed(2)}`;
    };

    applyMorphFrame(0);

    const tick = (now: number) => {
      const p = Math.min(1, (now - startTime) / MORPH_DURATION_MS);
      applyMorphFrame(p);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        isMorphing = false;
        host.removeAttribute("data-morphing");
        syncStaticClosedFrame();
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      isMorphing = false;
      window.cancelAnimationFrame(rafId);
      stopObserving();
      host.removeAttribute("data-morphing");
      svg.style.transform = "";
      path.style.strokeWidth = "";
      path.style.strokeDasharray = "";
      path.style.strokeDashoffset = "";
    };
  }, [active]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-custom-composer-border={active ? "active" : "idle"}
      className="mono-composer-border-overlay"
    >
      <svg
        ref={svgRef}
        fill="none"
        className="mono-composer-border-svg"
        style={{ display: "none" }}
      >
        <path ref={pathRef} className="mono-composer-border-path" />
      </svg>
    </div>
  );
}
