"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The player workspace.
 *
 * Reading is the default state, so both side panels retract. What survives from
 * the previous version is the parts that were load-bearing: pointer capture
 * rather than window listeners, persistence at the point of change rather than
 * from an effect, and keyboard-reachable dividers.
 *
 * Below 860px this stops being a three-pane layout altogether. The panes become
 * one view at a time behind a bottom switcher, because a compressed desktop
 * workspace at 390px is not a mobile design.
 */

const LIMITS = {
  rail: { min: 190, max: 400, initial: 262 },
  tutor: { min: 320, max: 720, initial: 400 },
};

const STORAGE_KEY = "agent-tutor:workspace";

export type PaneId = "rail" | "reader" | "tutor";

interface Layout {
  rail: number;
  tutor: number;
  railOpen: boolean;
  tutorOpen: boolean;
}

const DEFAULTS: Layout = {
  rail: LIMITS.rail.initial,
  tutor: LIMITS.tutor.initial,
  railOpen: true,
  tutorOpen: true,
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function load(): Layout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Layout>;
    return {
      rail: clamp(Number(p.rail) || DEFAULTS.rail, LIMITS.rail.min, LIMITS.rail.max),
      tutor: clamp(Number(p.tutor) || DEFAULTS.tutor, LIMITS.tutor.min, LIMITS.tutor.max),
      railOpen: p.railOpen ?? DEFAULTS.railOpen,
      tutorOpen: p.tutorOpen ?? DEFAULTS.tutorOpen,
    };
  } catch {
    // Private window, blocked site data, or a thumbnailer where the accessor
    // itself throws. Defaults are always a correct answer.
    return DEFAULTS;
  }
}

export interface WorkspaceProps {
  bar: React.ReactNode;
  rail: React.ReactNode;
  reader: React.ReactNode;
  tutor: React.ReactNode;
  /** Rendered inside the bar so the toggles sit with the rest of the chrome. */
  controls?: (state: {
    railOpen: boolean;
    tutorOpen: boolean;
    toggleRail: () => void;
    toggleTutor: () => void;
  }) => React.ReactNode;
  tabs?: (state: { active: PaneId; setActive: (p: PaneId) => void }) => React.ReactNode;
  /** Mirrors mobile pane selection back to the shell, for unread badges. */
  onPaneChange?: (pane: PaneId) => void;
}

export function Workspace({
  bar,
  rail,
  reader,
  tutor,
  controls,
  tabs,
  onPaneChange,
}: WorkspaceProps) {
  // Server and first client render must agree, so the stored layout is adopted
  // in an effect rather than read during render.
  const [layout, setLayout] = useState<Layout>(DEFAULTS);
  const [dragging, setDragging] = useState<null | "rail" | "tutor">(null);
  const [pane, setPane] = useState<PaneId>("reader");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => setLayout(load()), []);

  /**
   * Persist at the point of change, NOT from an effect on `layout`.
   *
   * An effect keyed on the layout also fires for the mount render, where the
   * value is still the defaults, so every page load wrote the defaults over the
   * saved layout before the stored one had been adopted.
   */
  const commit = useCallback((next: (prev: Layout) => Layout) => {
    setLayout((prev) => {
      const value = next(prev);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        /* not worth failing a lesson over */
      }
      return value;
    });
  }, []);

  const selectPane = useCallback(
    (p: PaneId) => {
      setPane(p);
      onPaneChange?.(p);
    },
    [onPaneChange],
  );

  /**
   * Pointer capture, not a window listener attached from an effect.
   *
   * The effect version only attaches after React commits, so movement in that
   * gap is dropped. Invisible during a slow hand-drag, but it makes the divider
   * miss short fast ones entirely.
   */
  const startDrag = useCallback(
    (which: "rail" | "tutor") => (e: React.PointerEvent<HTMLDivElement>) => {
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
            : {
                ...prev,
                tutor: clamp(box.right - ev.clientX, LIMITS.tutor.min, LIMITS.tutor.max),
              },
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
    [commit],
  );

  /** A divider you cannot use without a mouse is one half the users lose. */
  const onKey = (which: "rail" | "tutor") => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    commit((prev) =>
      which === "rail"
        ? { ...prev, rail: clamp(prev.rail + dir * step, LIMITS.rail.min, LIMITS.rail.max) }
        : { ...prev, tutor: clamp(prev.tutor - dir * step, LIMITS.tutor.min, LIMITS.tutor.max) },
    );
  };

  const divider = (which: "rail" | "tutor") => (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={which === "rail" ? "Resize curriculum" : "Resize tutor"}
      aria-valuenow={Math.round(layout[which])}
      aria-valuemin={LIMITS[which].min}
      aria-valuemax={LIMITS[which].max}
      tabIndex={0}
      data-dragging={dragging === which}
      onPointerDown={startDrag(which)}
      onDoubleClick={() => commit((prev) => ({ ...prev, [which]: LIMITS[which].initial }))}
      onKeyDown={onKey(which)}
    />
  );

  const toggleRail = useCallback(
    () => commit((p) => ({ ...p, railOpen: !p.railOpen })),
    [commit],
  );
  const toggleTutor = useCallback(
    () => commit((p) => ({ ...p, tutorOpen: !p.tutorOpen })),
    [commit],
  );

  return (
    <div className="session" ref={rootRef}>
      <div className="session-bar">
        {bar}
        <span className="spacer" />
        {controls?.({
          railOpen: layout.railOpen,
          tutorOpen: layout.tutorOpen,
          toggleRail,
          toggleTutor,
        })}
      </div>

      <div className="session-body">
        {/* On mobile every pane is mounted but only one is shown, so the tutor
            log keeps its scroll position and the reader does not refetch when
            the learner flicks between them. */}
        <aside
          className="pane pane-scroll"
          style={{ flex: `0 0 ${layout.rail}px` }}
          data-collapsed={!layout.railOpen}
          data-mobile-hidden={pane !== "rail"}
          aria-label="Curriculum"
        >
          {rail}
        </aside>
        {layout.railOpen && divider("rail")}

        <main
          className="pane pane-scroll reader"
          style={{ flex: "1 1 0" }}
          data-mobile-hidden={pane !== "reader"}
          id="main"
        >
          {reader}
        </main>

        {layout.tutorOpen && divider("tutor")}
        <section
          className="pane tutor"
          style={{ flex: `0 0 ${layout.tutor}px` }}
          data-collapsed={!layout.tutorOpen}
          data-mobile-hidden={pane !== "tutor"}
          aria-label="Tutor"
        >
          {tutor}
        </section>
      </div>

      {tabs?.({ active: pane, setActive: selectPane })}
    </div>
  );
}
