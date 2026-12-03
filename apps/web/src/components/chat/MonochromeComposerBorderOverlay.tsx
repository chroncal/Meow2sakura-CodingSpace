import { useLayoutEffect, useRef } from "react";

import { observeResize } from "~/lib/observeResize";

interface MonochromeComposerBorderOverlayProps {
  /** True once the composer is docked in an active conversation (not Draft Hero). */
  readonly active: boolean;
}

/** Expands the Draft Hero's 2px horizontal ink line directly into the docked 16px rounded frame. */
export function MonochromeComposerBorderOverlay({ active }: MonochromeComposerBorderOverlayProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const wasActiveRef = useRef(active);
  const lastDraftLineYRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the Draft Hero horizontal line Y position via observeResize and runs the Web Animations API line-to-box morph on dock
  useLayoutEffect(() => {
    const host = hostRef.current;
    const surface = host?.parentElement ?? null;

    if (!active) {
      wasActiveRef.current = false;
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

    const justActivated = !wasActiveRef.current;
    wasActiveRef.current = true;

    const frame = frameRef.current;
    if (!justActivated || !frame || !surface) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof frame.animate !== "function") return;

    const surfaceHeight = surface.getBoundingClientRect().height;
    if (surfaceHeight <= 8) return;

    const fallbackY = Math.round(surfaceHeight * 0.56);
    const startY = Math.max(4, Math.min(surfaceHeight - 6, lastDraftLineYRef.current ?? fallbackY));

    frame.setAttribute("data-morphing", "true");
    const animation = frame.animate(
      [
        {
          top: `${startY}px`,
          bottom: `${Math.max(0, surfaceHeight - startY - 2)}px`,
          borderRadius: "2px",
        },
        {
          top: "0px",
          bottom: "0px",
          borderRadius: "16px",
        },
      ],
      {
        duration: 480,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
    );

    void animation.finished
      .catch(() => undefined)
      .then(() => {
        frame.removeAttribute("data-morphing");
      });

    return () => {
      animation.cancel();
      frame.removeAttribute("data-morphing");
    };
  }, [active]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-custom-composer-border={active ? "active" : "idle"}
      className="mono-composer-border-overlay"
    >
      {active ? <div ref={frameRef} className="mono-composer-border-frame" /> : null}
    </div>
  );
}
