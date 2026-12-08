"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { Group, Panel, Separator, usePanelRef, type Layout, type PanelSize } from "react-resizable-panels";
import { writePlayerLayout } from "@/lib/ui/player-layout";
import { ChatCircleTextIcon, ListBulletsIcon, ReadCvLogoIcon } from "@phosphor-icons/react/dist/ssr";

export type PaneId = "outline" | "lesson" | "tutor";

/** What every slot is handed: the layout's state and its levers. */
export interface PlayerControls {
  mobile: boolean;
  /** The one pane shown on a phone. Ignored on desktop. */
  pane: PaneId;
  outlineCollapsed: boolean;
  tutorCollapsed: boolean;
  /** Both side panes folded away: the lesson alone. */
  focus: boolean;
  unread: boolean;
  toggleOutline: () => void;
  toggleTutor: () => void;
  toggleFocus: () => void;
  reveal: (pane: PaneId) => void;
}

export interface PlayerHandle {
  reveal: (pane: PaneId) => void;
}

export interface PlayerLayoutProps {
  ref?: Ref<PlayerHandle>;
  className?: string;
  bar: (c: PlayerControls) => ReactNode;
  outline: (c: PlayerControls) => ReactNode;
  lesson: ReactNode;
  tutor: (c: PlayerControls) => ReactNode;
  /** The learner's last arrangement, read from a cookie by the server. */
  initialLayout?: Layout;
  /** Bumps whenever the tutor says something; drives the unread mark. */
  tutorActivity: number;
  /** Lesson navigation for the keyboard; the shell owns the curriculum. */
  onPrev?: () => void;
  onNext?: () => void;
}

/** Width of a folded side pane: room for one column of controls. */
const MINI = 60;
const MOBILE = "(max-width: 860px)";

function subscribeMedia(onChange: () => void) {
  const m = window.matchMedia(MOBILE);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}

/**
 * Three panes the learner arranges: the curriculum, the lesson, the tutor.
 *
 * Every boundary drags, and both side panes fold down to a strip rather than
 * vanishing, so a folded pane still shows where you are and whether the tutor
 * has answered. The layout persists in a cookie, so the server draws it. On a phone the same three
 * panes stay mounted and one is shown at a time, so switching to the tutor
 * mid-exercise loses neither the draft nor the code.
 */
export function PlayerLayout({
  ref,
  className = "",
  bar,
  outline,
  lesson,
  tutor,
  initialLayout,
  tutorActivity,
  onPrev,
  onNext,
}: PlayerLayoutProps) {
  const mobile = useSyncExternalStore(
    subscribeMedia,
    () => window.matchMedia(MOBILE).matches,
    () => false,
  );

  const outlineRef = usePanelRef();
  const tutorRef = usePanelRef();
  const groupEl = useRef<HTMLDivElement>(null);

  const [pane, setPane] = useState<PaneId>("lesson");
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [tutorCollapsed, setTutorCollapsed] = useState(false);
  const [unread, setUnread] = useState(false);

  /**
   * Folding animates; dragging does not. The library sets flex-grow directly,
   * so a transition left on permanently would make panes trail the pointer
   * and ease on every window resize. It goes on for one move and comes off.
   */
  const animate = useCallback(() => {
    const el = groupEl.current;
    if (!el) return;
    el.dataset.animating = "";
    window.setTimeout(() => {
      delete el.dataset.animating;
    }, 380);
  }, []);

  const setCollapsed = useCallback(
    (which: "outline" | "tutor", collapsed: boolean) => {
      const panel = (which === "outline" ? outlineRef : tutorRef).current;
      if (!panel || panel.isCollapsed() === collapsed) return;
      animate();
      if (collapsed) panel.collapse();
      else panel.expand();
    },
    [animate, outlineRef, tutorRef],
  );

  const toggleOutline = useCallback(() => {
    if (mobile) return setPane((p) => (p === "outline" ? "lesson" : "outline"));
    setCollapsed("outline", !outlineRef.current?.isCollapsed());
  }, [mobile, outlineRef, setCollapsed]);

  const toggleTutor = useCallback(() => {
    if (mobile) return setPane((p) => (p === "tutor" ? "lesson" : "tutor"));
    setCollapsed("tutor", !tutorRef.current?.isCollapsed());
  }, [mobile, setCollapsed, tutorRef]);

  const focus = outlineCollapsed && tutorCollapsed;
  const toggleFocus = useCallback(() => {
    if (mobile) return setPane("lesson");
    setCollapsed("outline", !focus);
    setCollapsed("tutor", !focus);
  }, [focus, mobile, setCollapsed]);

  const reveal = useCallback(
    (p: PaneId) => {
      if (mobile) return setPane(p);
      if (p === "outline") setCollapsed("outline", false);
      if (p === "tutor") setCollapsed("tutor", false);
    },
    [mobile, setCollapsed],
  );

  useImperativeHandle(ref, () => ({ reveal }), [reveal]);

  // Unread: an answer that lands while the tutor is folded or off-screen.
  const tutorVisible = mobile ? pane === "tutor" : !tutorCollapsed;
  const lastActivity = useRef(tutorActivity);
  useEffect(() => {
    if (tutorActivity === lastActivity.current) return;
    lastActivity.current = tutorActivity;
    if (!tutorVisible) setUnread(true);
  }, [tutorActivity, tutorVisible]);
  useEffect(() => {
    if (tutorVisible) setUnread(false);
  }, [tutorVisible]);

  // Keyboard. Never while typing, and never inside a widget's own controls:
  // a shadow root retargets events to its host, so read the real origin.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const origin = (e.composedPath()[0] ?? e.target) as HTMLElement | null;
      if (
        origin &&
        (origin.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(origin.tagName) ||
          origin.closest?.(".monaco-editor, [role=slider], [role=textbox]"))
      ) {
        return;
      }
      const act: Record<string, (() => void) | undefined> = {
        "[": toggleOutline,
        "]": toggleTutor,
        "\\": toggleFocus,
        n: onNext,
        p: onPrev,
        "/": () => {
          reveal("tutor");
          window.setTimeout(() => document.getElementById("tutor-input")?.focus(), 60);
        },
      };
      const run = act[e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext, onPrev, reveal, toggleFocus, toggleOutline, toggleTutor]);

  const controls: PlayerControls = {
    mobile,
    pane,
    outlineCollapsed: !mobile && outlineCollapsed,
    tutorCollapsed: !mobile && tutorCollapsed,
    focus: !mobile && focus,
    unread,
    toggleOutline,
    toggleTutor,
    toggleFocus,
    reveal,
  };

  const folded = (set: (v: boolean) => void) => (size: PanelSize) => set(size.inPixels <= MINI + 4);

  return (
    <div className={`play ${className}`} data-pane={pane}>
      <header className="play-bar">{bar(controls)}</header>

      <Group
        id="play-group"
        className="play-group"
        elementRef={groupEl}
        orientation="horizontal"
        defaultLayout={initialLayout}
        onLayoutChanged={(layout) => {
          if (!mobile) writePlayerLayout(layout);
        }}
      >
        <Panel
          id="play-outline"
          panelRef={outlineRef}
          className="play-pane-inner"
          defaultSize={288}
          minSize={232}
          maxSize={420}
          collapsible
          collapsedSize={MINI}
          groupResizeBehavior="preserve-pixel-size"
          onResize={folded(setOutlineCollapsed)}
        >
          <div className="play-card play-outline-card" data-collapsed={controls.outlineCollapsed || undefined}>
            {outline(controls)}
          </div>
        </Panel>

        <Separator className="play-sep" id="play-sep-left">
          <span className="play-sep-grip" />
        </Separator>

        <Panel id="play-lesson" className="play-pane-inner" minSize={420}>
          <div className="play-card play-lesson-card">{lesson}</div>
        </Panel>

        <Separator className="play-sep" id="play-sep-right">
          <span className="play-sep-grip" />
        </Separator>

        <Panel
          id="play-tutor"
          panelRef={tutorRef}
          className="play-pane-inner"
          defaultSize={400}
          minSize={320}
          maxSize={680}
          collapsible
          collapsedSize={MINI}
          groupResizeBehavior="preserve-pixel-size"
          onResize={folded(setTutorCollapsed)}
        >
          <div className="play-card play-tutor-card" data-collapsed={controls.tutorCollapsed || undefined}>
            {tutor(controls)}
          </div>
        </Panel>
      </Group>

      <nav className="play-tabs" aria-label="Session panes">
        {(
          [
            ["outline", "Lessons", ListBulletsIcon],
            ["lesson", "Lesson", ReadCvLogoIcon],
            ["tutor", "Tutor", ChatCircleTextIcon],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            className="play-tab"
            aria-pressed={pane === id}
            data-unread={(id === "tutor" && unread) || undefined}
            onClick={() => setPane(id)}
          >
            <Icon size={20} weight={pane === id ? "fill" : "regular"} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
