"use client";

import { useEffect, type RefObject } from "react";

/**
 * Close an overlay on Escape or on a pointer press outside it.
 *
 * `pointerdown` rather than `click`: a click fires after the press completes,
 * so a menu that closes on click stays open through a drag that started inside
 * it and ended outside. Capture phase, so a child that stops propagation
 * cannot trap the menu open.
 */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
) {
  useEffect(() => {
    if (!open) return;

    const onPointer = (e: PointerEvent) => {
      const el = ref.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };

    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [ref, open, onClose]);
}
