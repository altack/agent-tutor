"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Three-pane workspace with draggable dividers.
 *
 * The learner spends hours in here, and how much room the lesson gets versus
 * the chat is a personal call — so the widths are theirs to set and they
 * persist per browser. Everything is one flex row: the two side panels carry an
 * explicit width, the middle takes the rest, which keeps the middle honest when
 * the window resizes.
 */

const LIMITS = {
  rail: { min: 180, max: 420, initial: 248 },
  chat: { min: 300, max: 720, initial: 430 },
};

const STORAGE_KEY = "agent-tutor:panes";

type Widths = { rail: number; chat: number };

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function load(): Widths {
  const fallback = { rail: LIMITS.rail.initial, chat: LIMITS.chat.initial };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Widths>;
    return {
      rail: clamp(Number(parsed.rail) || fallback.rail, LIMITS.rail.min, LIMITS.rail.max),
      chat: clamp(Number(parsed.chat) || fallback.chat, LIMITS.chat.min, LIMITS.chat.max),
    };
  } catch {
    // Private window, blocked site data, or a thumbnailer where the accessor
    // itself throws. Defaults are always a correct answer.
    return fallback;
  }
}

export function Workspace({
  rail,
  center,
  chat,
}: {
  rail: React.ReactNode;
  center: React.ReactNode;
  chat: React.ReactNode;
}) {
  // Server and first client render must agree, so start from the defaults and
  // adopt the stored widths in an effect.
  const [w, setW] = useState<Widths>({
    rail: LIMITS.rail.initial,
    chat: LIMITS.chat.initial,
  });
  const [dragging, setDragging] = useState<null | "rail" | "chat">(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Server and client must first render the same thing, so the stored widths
  // are adopted in an effect rather than in the initial state.
  useEffect(() => setW(load()), []);

  /**
   * Persist on change, NOT from an effect on `w`.
   *
   * An effect keyed on `w` also fires for the mount render, where `w` is still
   * the defaults — so every page load wrote the defaults back over the saved
   * layout before the stored values had been adopted. Widths only ever change
   * from a drag, a key press, or a double-click, so saving at the point of
   * change is both simpler and free of that race.
   */
  const commit = useCallback((next: Widths | ((prev: Widths) => Widths)) => {
    setW((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        /* not worth failing a lesson over */
      }
      return value;
    });
  }, []);

  /**
   * Pointer capture, not a window listener attached from an effect.
   *
   * The effect version only attaches after React has committed the state
   * change, so any movement in that gap is dropped — invisible during a normal
   * hand-drag, but it makes the divider miss short, fast drags entirely.
   * Capturing on pointerdown means this element receives every subsequent move
   * for that pointer, including ones outside its own 5px hit box.
   */
  const startDrag = useCallback(
    (which: "rail" | "chat") => (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      setDragging(which);

      const move = (ev: PointerEvent) => {
        const box = rootRef.current?.getBoundingClientRect();
        if (!box) return;
        commit((prev) =>
          which === "rail"
            ? { ...prev, rail: clamp(ev.clientX - box.left, LIMITS.rail.min, LIMITS.rail.max) }
            : { ...prev, chat: clamp(box.right - ev.clientX, LIMITS.chat.min, LIMITS.chat.max) },
        );
      };
      const stop = () => {
        el.releasePointerCapture?.(e.pointerId);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", stop);
        el.removeEventListener("pointercancel", stop);
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setDragging(null);
      };

      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", stop);
      el.addEventListener("pointercancel", stop);
      // Without this the drag selects text across both panels.
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";
    },
    [],
  );

  /** A divider you cannot use without a mouse is a divider half the users lose. */
  const onKey = (which: "rail" | "chat") => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    commit((prev) =>
      which === "rail"
        ? { ...prev, rail: clamp(prev.rail + dir * step, LIMITS.rail.min, LIMITS.rail.max) }
        : { ...prev, chat: clamp(prev.chat - dir * step, LIMITS.chat.min, LIMITS.chat.max) },
    );
  };

  const divider = (which: "rail" | "chat") => (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={which === "rail" ? "Resize curriculum panel" : "Resize chat panel"}
      aria-valuenow={Math.round(w[which])}
      aria-valuemin={LIMITS[which].min}
      aria-valuemax={LIMITS[which].max}
      tabIndex={0}
      data-dragging={dragging === which}
      onPointerDown={startDrag(which)}
      onDoubleClick={() =>
        commit((prev) => ({ ...prev, [which]: LIMITS[which].initial }))
      }
      onKeyDown={onKey(which)}
    />
  );

  return (
    <div className="session" ref={rootRef}>
      <aside className="panel panel-scroll" style={{ flex: `0 0 ${w.rail}px` }}>
        {rail}
      </aside>
      {divider("rail")}
      <main className="panel panel-scroll" style={{ flex: "1 1 0" }}>
        {center}
      </main>
      {divider("chat")}
      <section className="panel chat" style={{ flex: `0 0 ${w.chat}px` }}>
        {chat}
      </section>
    </div>
  );
}
