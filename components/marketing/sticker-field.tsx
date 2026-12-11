"use client";

import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

export interface FieldSticker {
  id: string;
  /** Left and top of the sticker, in percent of the field. */
  x: number;
  y: number;
  /** Width in pixels at full size; the field scales it down on small screens. */
  size: number;
  rotate?: number;
  /** Which of three bobbing rhythms it follows, so neighbours drift apart. */
  beat?: 0 | 1 | 2;
  /** Left out on small screens, where the field is short. */
  spare?: boolean;
  node: ReactNode;
}

/**
 * Stickers scattered over a section, which a visitor can pick up and move.
 * A toy, not content: hidden from assistive tech, and nothing remembers where
 * they were put. The drag writes the position straight to the element, so a
 * move never re-renders the page.
 */
export function StickerField({ items, className = "" }: { items: FieldSticker[]; className?: string }) {
  const top = useRef(items.length);
  return (
    <div className={`stk-field ${className}`} aria-hidden="true">
      {items.map((s, i) => (
        <span
          key={s.id}
          className="stk-item"
          data-beat={s.beat ?? i % 3}
          data-spare={s.spare || undefined}
          style={
            {
              "--x": `${s.x}%`,
              "--y": `${s.y}%`,
              "--s": `${s.size}px`,
              "--r": `${s.rotate ?? 0}deg`,
              "--i": i,
            } as CSSProperties
          }
          onPointerDown={(e) => pickUp(e, top)}
        >
          <span className="stk-bob">{s.node}</span>
        </span>
      ))}
    </div>
  );
}

function pickUp(e: ReactPointerEvent<HTMLElement>, top: { current: number }) {
  if (e.button !== 0) return;
  const el = e.currentTarget;
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  const x0 = e.clientX - Number(el.dataset.dx ?? 0);
  const y0 = e.clientY - Number(el.dataset.dy ?? 0);
  top.current += 1;
  el.style.zIndex = String(top.current);
  el.dataset.held = "";
  const move = (ev: PointerEvent) => {
    const dx = Math.round(ev.clientX - x0);
    const dy = Math.round(ev.clientY - y0);
    el.dataset.dx = String(dx);
    el.dataset.dy = String(dy);
    el.style.translate = `${dx}px ${dy}px`;
  };
  const drop = () => {
    delete el.dataset.held;
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", drop);
    el.removeEventListener("pointercancel", drop);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", drop);
  el.addEventListener("pointercancel", drop);
}
