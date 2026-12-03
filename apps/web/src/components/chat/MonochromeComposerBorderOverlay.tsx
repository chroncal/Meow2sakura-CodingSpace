import { useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

interface MonochromeComposerBorderOverlayProps {
  /** True once the composer is docked in an active conversation (not Draft Hero). */
  readonly active: boolean;
}

const STROKE_WIDTH = 1.5;
const MAX_CORNER_RADIUS = 16;

/**
 * Draws a crisp monochrome rounded rectangle around the docked composer.
 * When transitioning from the borderless Draft Hero (single horizontal line)
 * into a docked conversation after sending a message, the top horizontal line
 * smoothly bends around all four corners and wraps closed at bottom-center.
 */
export function MonochromeComposerBorderOverlay({ active }: MonochromeComposerBorderOverlayProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const leftPathRef = useRef<SVGPathElement | null>(null);
  const rightPathRef = useRef<SVGPathElement | null>(null);
  const wasActiveRef = useRef(active);
  const pendingWrapRef = useRef(false);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks composer surface dimensions via observeResize for crisp unstretched SVG rounded corners
  useLayoutEffect(() => {
    if (active && !wasActiveRef.current) {
      pendingWrapRef.current = true;
    }
    wasActiveRef.current = active;

    if (!active) return;
    const node = hostRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      const width = Math.round(rect.width * 2) / 2;
      const height = Math.round(rect.height * 2) / 2;
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    measure();
    return observeResize([node], measure);
  }, [active]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs imperative Web Animations API stroke wrap once the SVG path is measured after docking
  useLayoutEffect(() => {
    if (!active || !pendingWrapRef.current || size.width <= 4 || size.height <= 4) {
      return;
    }
    const leftPath = leftPathRef.current;
    const rightPath = rightPathRef.current;
    if (!leftPath || !rightPath) return;

    pendingWrapRef.current = false;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof leftPath.animate !== "function") return;

    const inset = STROKE_WIDTH / 2;
    const r = Math.min(
      MAX_CORNER_RADIUS,
      (size.height - STROKE_WIDTH) / 2,
      (size.width - STROKE_WIDTH) / 2,
    );
    const topHalfLength = Math.max(0, size.width / 2 - inset - r * 0.85);
    const totalLength = leftPath.getTotalLength();
    if (totalLength <= 0) return;

    const startOffset = Math.max(0, totalLength - topHalfLength);
    const options: KeyframeAnimationOptions = {
      duration: 640,
      delay: 70,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    };

    const host = hostRef.current;
    host?.setAttribute("data-wrapping", "true");

    const finishedPromises: Promise<unknown>[] = [];
    for (const path of [leftPath, rightPath]) {
      path.style.strokeDasharray = `${totalLength}`;
      const anim = path.animate(
        [{ strokeDashoffset: startOffset }, { strokeDashoffset: 0 }],
        options,
      );
      finishedPromises.push(
        anim.finished
          .catch(() => undefined)
          .then(() => {
            path.style.strokeDasharray = "";
            path.style.strokeDashoffset = "";
          }),
      );
    }

    void Promise.all(finishedPromises).then(() => {
      host?.removeAttribute("data-wrapping");
    });
  }, [active, size.height, size.width]);

  if (!active) return null;

  const { width, height } = size;
  const inset = STROKE_WIDTH / 2;
  const r =
    width > STROKE_WIDTH && height > STROKE_WIDTH
      ? Math.max(
          0,
          Math.min(MAX_CORNER_RADIUS, (height - STROKE_WIDTH) / 2, (width - STROKE_WIDTH) / 2),
        )
      : 0;
  const x0 = inset;
  const x1 = Math.max(inset, width - inset);
  const xm = width / 2;
  const y0 = inset;
  const y1 = Math.max(inset, height - inset);

  const leftD =
    width > STROKE_WIDTH && height > STROKE_WIDTH
      ? `M ${xm} ${y0} H ${x0 + r} A ${r} ${r} 0 0 0 ${x0} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 0 ${x0 + r} ${y1} H ${xm}`
      : "";
  const rightD =
    width > STROKE_WIDTH && height > STROKE_WIDTH
      ? `M ${xm} ${y0} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${xm}`
      : "";

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-custom-composer-border="true"
      className="mono-composer-border-overlay"
    >
      {width > STROKE_WIDTH && height > STROKE_WIDTH ? (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          fill="none"
          className="mono-composer-border-svg"
        >
          <path ref={leftPathRef} d={leftD} className="mono-composer-border-path" />
          <path ref={rightPathRef} d={rightD} className="mono-composer-border-path" />
        </svg>
      ) : null}
    </div>
  );
}
