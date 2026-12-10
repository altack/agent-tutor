"use client";

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
  type RefObject,
} from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ListBulletsIcon,
  PauseIcon,
  PlayIcon,
  SpeakerHighIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { NarrationView } from "@/app/actions/course";
import { lessonBlocks } from "@/lib/course/narration-blocks";
import { narrationSections, segmentFrom } from "@/lib/course/narration-sections";

const RATES = [1, 1.25, 1.5, 0.75] as const;
const RATE_KEY = "agenttutor.narration-rate";
/** After the reader scrolls by hand, the narration leaves the page where they put it this long. */
const HANDS_OFF_MS = 6_000;

type Phase = "idle" | "playing" | "paused";

/** What the page around the player can ask of it. */
export interface NarratorControl {
  /** The lesson block a node of the text is in, when the narration can start there; else null. */
  blockOf(node: Node): number | null;
  /** Starts the voice (or moves it) at the first part about this block or after it. */
  playFrom(block: number): void;
}

/**
 * The lesson read aloud by its teacher, from the dock.
 *
 * Idle, it is one button with the running time. Playing, the dock grows a
 * playhead, the speed, and a way to stop, and the paragraph being talked about
 * is marked in the text, so listening and reading stay on the same line. The
 * page follows the voice until the reader scrolls themselves, and a chip over
 * the player names the section being read and leads back to it. Clicking the
 * text leaves the voice alone; the playhead moves it.
 *
 * The marking is done on the DOM directly: the voice moves several times a
 * second, and re-rendering the lesson for it would be the costliest way to
 * move one outline.
 */
export function Narrator({
  narration,
  content,
  title,
  courseName,
  proseRef,
  scrollRef,
  onBlock,
  control,
}: {
  narration: NarrationView;
  /** The body as the pane renders it, to count its blocks the same way. */
  content: string;
  title: string;
  courseName: string;
  proseRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  /** The block the voice moved to, before it is scrolled to: slides turn to it. */
  onBlock?: (index: number) => void;
  /** For "Listen from here" in the selection menu. */
  control?: Ref<NarratorControl>;
}) {
  const onBlockRef = useRef(onBlock);
  onBlockRef.current = onBlock;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [time, setTime] = useState(0);
  const [rate, setRate] = useState<number>(1);
  const [failed, setFailed] = useState(false);
  const marked = useRef<{ el: HTMLElement | null; segment: number }>({ el: null, segment: -1 });
  /** The section the voice is in, and where its block is from the reader's view. */
  const [where, setWhere] = useState<{ title: string; off: "above" | "below" | null } | null>(null);
  const handsOn = useRef(0);

  const segments = narration.segments;
  const parts = useMemo(() => lessonBlocks(content, title), [content, title]);
  const expected = parts.length;
  const sections = useMemo(() => narrationSections(parts, segments), [parts, segments]);
  const [menu, setMenu] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const duration = narration.durationS;

  /** The pane's top-level blocks, or null when they do not line up with the narration's count. */
  const blocks = useCallback((): HTMLElement[] | null => {
    const prose = proseRef.current?.querySelector(":scope > .prose");
    if (!prose || prose.querySelector(":scope > .prose-source")) return null;
    const els = Array.from(prose.children) as HTMLElement[];
    return els.length === expected ? els : null;
  }, [proseRef, expected]);

  // False from Stop until the next play. Rewinding to 0 on Stop fires one more
  // timeupdate after the mark is cleared; this keeps it from marking again.
  const live = useRef(false);

  const unmark = useCallback(() => {
    marked.current.el?.removeAttribute("data-narrating");
    sectionOf(marked.current.el)?.removeAttribute("data-narrating-section");
    marked.current = { el: null, segment: -1 };
    setWhere(null);
  }, []);

  /** Whether the marked block is on screen, and if not, which way it is. */
  const locate = useCallback(() => {
    const el = marked.current.el;
    const root = scrollRef.current;
    if (!el || !root) return;
    const box = el.getBoundingClientRect();
    const view = root.getBoundingClientRect();
    // A block hidden on another slide has no box; the slide turns to it.
    const off = box.height === 0 ? null : box.bottom < view.top + 24 ? "above" : box.top > view.bottom - 80 ? "below" : null;
    setWhere((w) => (w && w.off !== off ? { ...w, off } : w));
  }, [scrollRef]);

  const mark = useCallback(
    (t: number) => {
      let i = -1;
      for (let k = 0; k < segments.length; k++) {
        if (segments[k]!.start <= t + 0.05) i = k;
        else break;
      }
      if (i === marked.current.segment) return;
      const els = blocks();
      const el = i >= 0 && els ? (els[segments[i]!.block] ?? null) : null;
      if (el !== marked.current.el) {
        marked.current.el?.removeAttribute("data-narrating");
        el?.setAttribute("data-narrating", "");
        // The section heading too, so a reader who glances at the page sees
        // which part is being read, not only which paragraph.
        const was = sectionOf(marked.current.el);
        const now = sectionOf(el);
        if (was !== now) was?.removeAttribute("data-narrating-section");
        now?.setAttribute("data-narrating-section", "");
        if (el) setWhere({ title: now?.textContent?.trim() || "Opening", off: null });
        if (el) onBlockRef.current?.(segments[i]!.block);
        const root = scrollRef.current;
        if (el && root && Date.now() - handsOn.current > HANDS_OFF_MS) {
          // A frame later: a slide that turned to this block has drawn it by then.
          requestAnimationFrame(() => {
            const box = el.getBoundingClientRect();
            const view = root.getBoundingClientRect();
            if (box.top < view.top + 64 || box.bottom > view.bottom - 96) {
              const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
            }
          });
        } else if (el) {
          requestAnimationFrame(locate);
        }
      }
      marked.current = { el, segment: i };
    },
    [segments, blocks, scrollRef, locate],
  );

  /** Back to the voice: the reader asked, so the page follows it again. */
  const backToVoice = useCallback(() => {
    const el = marked.current.el;
    if (!el) return;
    handsOn.current = 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }, []);

  // The speed the learner last chose, on any lesson.
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(RATE_KEY));
    if ((RATES as readonly number[]).includes(saved)) setRate(saved);
  }, []);
  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, phase]);

  // A hand on the page (wheel, touch, keys) means the reader is driving.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || phase === "idle") return;
    const note = () => {
      handsOn.current = Date.now();
    };
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(locate);
    };
    root.addEventListener("wheel", note, { passive: true });
    root.addEventListener("touchmove", note, { passive: true });
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", note);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("wheel", note);
      root.removeEventListener("touchmove", note);
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", note);
    };
  }, [scrollRef, phase, locate]);

  const play = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setFailed(false);
    try {
      await audio.play();
    } catch (err) {
      // A refused autoplay is not a broken file; anything else is.
      if (!(err instanceof DOMException && err.name === "NotAllowedError")) setFailed(true);
    }
  }, []);
  const pause = useCallback(() => audioRef.current?.pause(), []);
  const stop = useCallback(() => {
    const audio = audioRef.current;
    live.current = false;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setTime(0);
    setPhase("idle");
    unmark();
  }, [unmark]);
  const seek = useCallback(
    (t: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      audio.currentTime = Math.max(0, Math.min(duration, t));
      setTime(audio.currentTime);
      mark(audio.currentTime);
    },
    [duration, mark],
  );

  /**
   * Plays from a moment of the recording, the page following from there. The
   * time is set before play: a file not loaded yet starts there once it is.
   */
  const playAt = useCallback(
    (at: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      handsOn.current = 0;
      seek(at);
      void play().then(() => {
        if (Math.abs(audio.currentTime - at) > 1) audio.currentTime = at;
      });
    },
    [seek, play],
  );

  const playFrom = useCallback(
    (block: number) => {
      const k = segmentFrom(segments, block);
      if (k >= 0) playAt(segments[k]!.start);
    },
    [segments, playAt],
  );

  const blockOf = useCallback(
    (node: Node) => {
      const els = blocks();
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      if (!els || !el) return null;
      const i = els.findIndex((b) => b.contains(el));
      return i >= 0 && segmentFrom(segments, i) >= 0 ? i : null;
    },
    [blocks, segments],
  );

  useImperativeHandle(control, () => ({ blockOf, playFrom }), [blockOf, playFrom]);

  // The sections list closes on a click elsewhere or Escape, and opens on the
  // section playing now, so the keys start from where the voice is.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setMenu(false);
      menuBtn.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    const list = menuRef.current;
    (list?.querySelector<HTMLButtonElement>("button[aria-current]") ?? list?.querySelector("button"))?.focus();
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // While the narration is on, the prose knows it (for the marks' easing).
  // A click on the text does nothing to the voice: a learner clicks to read,
  // select or think, and a voice that jumped or started on every click was
  // a surprise. The playhead is the way to move it.
  useEffect(() => {
    const prose = proseRef.current;
    if (!prose || phase === "idle") return;
    prose.setAttribute("data-narration", "");
    return () => prose.removeAttribute("data-narration");
  }, [proseRef, phase]);

  // L listens or pauses, under the same rules as the other shortcuts: never
  // while typing, never inside a widget's own controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== "l") return;
      const origin = (e.composedPath()[0] ?? e.target) as HTMLElement | null;
      if (
        origin &&
        (origin.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(origin.tagName) ||
          origin.closest?.(".monaco-editor, [role=slider], [role=textbox]"))
      ) {
        return;
      }
      e.preventDefault();
      if (audioRef.current?.paused === false) pause();
      else void play();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, pause]);

  // The system's media keys and lock screen, where the browser has them.
  useEffect(() => {
    if (phase === "idle" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({ title, artist: courseName, album: "Lesson narration" });
    session.setActionHandler("play", () => void play());
    session.setActionHandler("pause", pause);
    session.setActionHandler("seekbackward", () => seek((audioRef.current?.currentTime ?? 0) - 10));
    session.setActionHandler("seekforward", () => seek((audioRef.current?.currentTime ?? 0) + 10));
    return () => {
      for (const action of ["play", "pause", "seekbackward", "seekforward"] as const) {
        session.setActionHandler(action, null);
      }
    };
  }, [phase, title, courseName, play, pause, seek]);

  // Leaving the lesson ends the narration; nothing plays over the next one.
  useEffect(
    () => () => {
      audioRef.current?.pause();
      unmark();
    },
    [unmark],
  );

  const nextRate = () => {
    const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length] ?? 1;
    setRate(next);
    window.localStorage.setItem(RATE_KEY, String(next));
  };

  const audio = (
    <audio
      ref={audioRef}
      src={narration.src}
      preload="none"
      onPlay={() => {
        live.current = true;
        setPhase("playing");
      }}
      onPause={(e) => {
        if (!e.currentTarget.ended) setPhase((p) => (p === "idle" ? p : "paused"));
      }}
      onTimeUpdate={(e) => {
        if (!live.current) return;
        setTime(e.currentTarget.currentTime);
        mark(e.currentTarget.currentTime);
      }}
      onEnded={stop}
      onError={() => {
        live.current = false;
        setFailed(true);
        setPhase("idle");
        unmark();
      }}
    />
  );

  // The section the voice is in, for the list.
  let current = -1;
  if (phase !== "idle") sections.forEach((s, n) => s.start <= time + 0.05 && (current = n));

  const sectionsMenu = sections.length > 1 && (
    <>
      <button
        ref={menuBtn}
        type="button"
        className="ui-icon-btn plain sm play-narr-sections"
        aria-expanded={menu}
        aria-controls={menuId}
        onClick={() => setMenu((m) => !m)}
        aria-label="Listen from a section"
        title="Listen from a section"
      >
        <ListBulletsIcon size={16} weight="bold" />
      </button>
      {menu && (
        <div
          ref={menuRef}
          id={menuId}
          className="play-narr-menu"
          role="group"
          aria-label="Listen from a section"
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = Array.from(e.currentTarget.querySelectorAll("button"));
            const at = items.indexOf(document.activeElement as HTMLButtonElement);
            items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }}
        >
          <p className="play-narr-menu-h">Listen from</p>
          <ol>
            {sections.map((s, n) => (
              <li key={s.block}>
                <button
                  type="button"
                  aria-current={n === current ? "true" : undefined}
                  onClick={() => {
                    setMenu(false);
                    playAt(s.start);
                  }}
                >
                  <span className="play-narr-menu-n" aria-hidden="true">
                    {n === current ? <SpeakerHighIcon size={12} weight="fill" /> : n + 1}
                  </span>
                  <span className="play-narr-menu-t">{s.title}</span>
                  <span className="play-narr-menu-at">{clock(s.start)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );

  // One wrapper in every phase, with the audio element first: React keeps it
  // mounted across the switch, so starting to play never swaps the element out.
  const playing = phase === "playing";
  return (
    <div ref={wrapRef} className="play-narr" data-phase={phase} role="group" aria-label="Lesson narration">
      {audio}
      {phase === "idle" ? (
        <>
          <button
            type="button"
            className="ui-btn ghost sm play-narr-start"
            onClick={() => void play()}
            title="Listen to this lesson  L"
            data-failed={failed || undefined}
          >
            <SpeakerHighIcon size={15} weight="fill" />
            <span className="play-dock-label">{failed ? "Can't play it" : "Listen"}</span>
            <span className="play-narr-len">{minutes(duration)}</span>
          </button>
          {sectionsMenu}
        </>
      ) : (
        <>
          {where && !menu && (
            <button
              type="button"
              className="play-narr-where"
              data-off={where.off ?? undefined}
              onClick={backToVoice}
              title={where.off ? "Back to where the narrator is" : "Where the narrator is"}
              aria-label={`Now reading: ${where.title}${where.off ? ". Go there" : ""}`}
            >
              <SpeakerHighIcon size={13} weight="fill" aria-hidden="true" />
              <span className="play-narr-where-k">Now reading</span>
              <span className="play-narr-where-t">{where.title}</span>
              {where.off === "above" && <ArrowUpIcon size={13} weight="bold" aria-hidden="true" />}
              {where.off === "below" && <ArrowDownIcon size={13} weight="bold" aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            className="ui-icon-btn plain sm play-narr-toggle"
            onClick={() => (playing ? pause() : void play())}
            aria-label={playing ? "Pause narration" : "Play narration"}
            title={playing ? "Pause  L" : "Play  L"}
          >
            {playing ? <PauseIcon size={16} weight="fill" /> : <PlayIcon size={16} weight="fill" />}
          </button>
          <input
            type="range"
            className="play-narr-track"
            min={0}
            max={duration}
            step={0.1}
            value={Math.min(time, duration)}
            onChange={(e) => {
              handsOn.current = 0;
              seek(Number(e.target.value));
            }}
            aria-label="Narration position"
            aria-valuetext={`${clock(time)} of ${clock(duration)}`}
            style={{ "--at": `${duration ? (Math.min(time, duration) / duration) * 100 : 0}%` } as CSSProperties}
          />
          <span className="play-narr-time">
            {clock(time)}
            <span> / {clock(duration)}</span>
          </span>
          {sectionsMenu}
          <button type="button" className="play-narr-rate" onClick={nextRate} aria-label={`Speed ${rate} times`} title="Speed">
            {rate}×
          </button>
          <button type="button" className="ui-icon-btn plain sm" onClick={stop} aria-label="Stop narration" title="Stop">
            <XIcon size={14} weight="bold" />
          </button>
        </>
      )}
    </div>
  );
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function minutes(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/**
 * The heading of the section a block belongs to: the nearest h2 at or before
 * it among the prose's top-level blocks (h3 in a lesson without h2s), or null
 * for the opening before the first heading.
 */
function sectionOf(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  const tag = el.parentElement?.querySelector(":scope > h2") ? "H2" : "H3";
  for (let at: Element | null = el; at; at = at.previousElementSibling) {
    if (at.tagName === tag) return at as HTMLElement;
  }
  return null;
}
