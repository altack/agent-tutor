"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChalkboardTeacherIcon,
  CheckIcon,
  NotePencilIcon,
  QuestionIcon,
  SparkleIcon,
  TrophyIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { WidgetEvent } from "@/components/arrow-island";
import { FigureFrame } from "@/components/figure-frame";
import { Markdown } from "@/components/markdown";
import { LessonHero } from "@/components/player/lesson-hero";
import { ExerciseCard, type ExerciseRun } from "@/components/player/exercise-card";
import { Island } from "@/components/player/island";
import { fetchLesson, type LessonView as Lesson } from "@/app/actions/course";
import type { WidgetMount } from "@/components/session-shell";
import type { Shape } from "@/lib/ui/course-theme";

export interface LessonViewProps {
  courseId: string;
  courseName: string;
  lessonId: number;
  /** 1-based place in the course, for the toolbar. */
  position: { index: number; total: number };
  completed: boolean;
  /** The tutor is teaching this lesson right now. */
  teaching: boolean;
  shape: Shape;
  titleOf: (lessonId: number) => string | undefined;
  widget: WidgetMount | null;
  /** The most recent graded run, whichever exercise it belongs to. */
  exerciseRun: ExerciseRun | null;
  /** Bumped by the shell to bring the tutor's widget into view. */
  focusWidget: number;
  onWidgetEvent: (event: WidgetEvent, widgetTitle: string, widgetId?: string) => void;
  onNavigate: (lessonId: number) => void;
  onAskTutor: (text: string) => void;
  onSubmitExercise: (exerciseId: string, code: string) => void;
  onNote: (lessonId: number, text: string) => void;
}

interface Selection {
  text: string;
  x: number;
  y: number;
}

/**
 * The reading surface, and the only place Arrow runs.
 *
 * Three kinds of content share it: course material from the pinned snapshot,
 * a widget the tutor wrote for this learner, and the learner's own exercise.
 * The tutor's widget sits first because it is the most perishable; the
 * exercise last because you do it after the reading.
 *
 * Reading is the main act, so the levers come to the text rather than the
 * other way round: select a sentence to ask about it or keep it, and the
 * toolbar that moves between lessons rides along at the bottom.
 */
export function LessonView(props: LessonViewProps) {
  const { courseId, lessonId } = props;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [noting, setNoting] = useState(false);
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);

  // The tutor's widget: where it is relative to the reader, and whether it
  // has been answered. A widget is written in answer to something the learner
  // just did, often while they are scrolled far from where it mounts, and the
  // tutor's next line ("pick one in the pane") assumes they can see it.
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [widgetAway, setWidgetAway] = useState<"above" | "below" | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const widget = props.widget;

  const widgetEl = useCallback(
    (id: string) =>
      articleRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`) ?? null,
    [],
  );

  const bringWidget = useCallback(
    (id: string) => {
      const el = widgetEl(id);
      if (!el) return false;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.removeAttribute("data-flash");
      // Restart the highlight even if it is still running from last time.
      void el.offsetWidth;
      el.setAttribute("data-flash", "");
      window.setTimeout(() => el.removeAttribute("data-flash"), 1800);
      return true;
    },
    [widgetEl],
  );

  // A freshly built widget (key 0 is the one restored on load) and every
  // "Show" from the chat queue a focus. It is retried until the element
  // exists: an exercise-slot widget mounts only once the lesson has loaded.
  useEffect(() => {
    if (widget && widget.key !== 0) pendingFocus.current = widget.id;
  }, [widget?.key, widget?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (widget && props.focusWidget > 0) pendingFocus.current = widget.id;
  }, [props.focusWidget]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const raf = requestAnimationFrame(() => {
      if (bringWidget(id)) pendingFocus.current = null;
    });
    return () => cancelAnimationFrame(raf);
  });

  // Is the live, unanswered widget off screen? Then the pill points at it.
  useEffect(() => {
    const root = scrollRef.current;
    if (!widget || widget.key === 0 || answered.has(widget.id) || !root) {
      setWidgetAway(null);
      return;
    }
    const el = widgetEl(widget.id);
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) setWidgetAway(null);
        else setWidgetAway(entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) ? "above" : "below");
      },
      { root, threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [widget, answered, widgetEl, lesson]);

  const onWidgetEvent = (e: WidgetEvent, title: string, id?: string) => {
    if (e.type === "answer" && id) setAnswered((s) => new Set(s).add(id));
    props.onWidgetEvent(e, title, id);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchLesson({ courseId, lessonId })
      .then((l) => {
        if (!cancelled) setLesson(l);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId, lessonId]);

  // A new lesson starts at the top; carrying the old scroll position into a
  // different document is disorienting.
  useEffect(() => {
    setNoting(false);
    setDraft("");
    setSelection(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [lessonId]);

  // Reading progress, written straight to the bar: a re-render per scroll
  // event would be the most expensive way to move one line.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollHeight - el.clientHeight;
      const v = max > 0 ? Math.min(1, el.scrollTop / max) : 0;
      barRef.current?.style.setProperty("--read", String(v));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [lesson]);

  // Select to ask. Only inside the lesson's own text, never inside the editor.
  useEffect(() => {
    const read = () => {
      const s = window.getSelection();
      const scroller = scrollRef.current;
      const article = articleRef.current;
      if (!s || s.isCollapsed || s.rangeCount === 0 || !scroller || !article) return setSelection(null);
      const range = s.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      if (!el || !article.contains(el) || el.closest(".play-editor, .play-island, textarea, input")) {
        return setSelection(null);
      }
      const text = s.toString().replace(/\s+/g, " ").trim();
      if (text.length < 3) return setSelection(null);
      const rect = range.getBoundingClientRect();
      const host = scroller.getBoundingClientRect();
      setSelection({
        text: text.slice(0, 600),
        x: Math.min(Math.max(rect.left + rect.width / 2 - host.left, 120), host.width - 120),
        y: rect.top - host.top + scroller.scrollTop,
      });
    };
    const onUp = () => window.setTimeout(read, 0);
    const onChange = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed) setSelection(null);
    };
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onUp);
    document.addEventListener("selectionchange", onChange);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onUp);
      document.removeEventListener("selectionchange", onChange);
    };
  }, []);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 2200);
    return () => window.clearTimeout(t);
  }, [flash]);

  const clearSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);

  const ask = () => {
    if (!selection) return;
    props.onAskTutor(`Explain this from lesson ${lessonId}, in other words than the lesson uses: "${selection.text}"`);
    clearSelection();
  };
  const keep = () => {
    if (!selection) return;
    props.onNote(lessonId, `“${selection.text}”`);
    setFlash("Saved to your notes");
    clearSelection();
  };

  const prevId = lesson?.prevId ?? null;
  const nextId = lesson?.nextId ?? null;
  const teachPrompt = lesson
    ? props.completed
      ? `Give me a harder question on lesson ${lesson.id}: ${lesson.title}`
      : `Teach me lesson ${lesson.id}: ${lesson.title}`
    : "";

  return (
    <div className="play-scroll play-lesson-scroll" ref={scrollRef}>
      <div className="play-read" aria-hidden="true">
        <span ref={barRef} />
      </div>

      {widget && widgetAway && (
        <div className="play-jump-wrap" data-dir={widgetAway}>
          <button type="button" className="play-jump" onClick={() => bringWidget(widget.id)}>
            <SparkleIcon size={13} weight="fill" />
            <span>
              <b>{widget.title}</b> is waiting for you
            </span>
            {widgetAway === "above" ? <ArrowUpIcon size={13} weight="bold" /> : <ArrowDownIcon size={13} weight="bold" />}
          </button>
        </div>
      )}

      <article className="play-article" ref={articleRef}>
        {props.widget?.slot === "reader" && (
          <Island
            kind="tutor"
            title={props.widget.title}
            label={props.widget.key === 0 ? "Restored" : "Built for you just now"}
            source={props.widget.source}
            context={props.widget.context}
            remountKey={props.widget.key}
            widgetId={props.widget.id}
            onEvent={(e) => onWidgetEvent(e, props.widget!.title, props.widget!.id)}
            foot={
              props.widget.key === 0
                ? "Restored from earlier in this session. Its own state resets on reload; the tutor's memory of it does not."
                : "Answer or explore here. It reaches the tutor the same way typing does."
            }
          />
        )}

        {error && (
          <p className="play-alert" role="alert">
            <WarningCircleIcon size={16} weight="fill" />
            <span>
              <strong>Could not load this lesson.</strong> {error}
            </span>
          </p>
        )}

        {loading && !lesson && <LessonSkeleton />}

        {lesson && (
          <div className="play-lesson-body" key={lesson.id} data-loading={loading || undefined}>
            <LessonHero
              shape={props.shape}
              phaseTitle={lesson.phaseTitle}
              lessonId={lesson.id}
              minutes={lesson.estimatedMinutes}
              title={lesson.title}
              objectives={lesson.objectives}
              badges={
                props.completed || props.teaching ? (
                  <>
                    {props.completed && (
                      <span className="ui-badge ok">
                        <CheckIcon size={11} weight="bold" /> Completed
                      </span>
                    )}
                    {props.teaching && (
                      <span className="ui-badge play-badge-tutor">
                        <ChalkboardTeacherIcon size={12} weight="fill" /> The tutor is here
                      </span>
                    )}
                  </>
                ) : undefined
              }
            />

            {/* Built in advance by the builder: the lesson's idea as something
                to watch. Ahead of the prose, because the object is the mental
                model the prose then names. */}
            {lesson.figures.map((f) => (
              <FigureFrame key={f.id} figure={f} />
            ))}

            <div className="play-prose">
              <Markdown>{lesson.content}</Markdown>
            </div>

            {/* Widgets the COURSE ships: part of the lesson, identical for
                every learner, so no "built for you" framing. */}
            {lesson.widgets.map((w) => (
              <Island
                key={w.id}
                kind="course"
                title={w.title}
                label="Part of this lesson"
                source={w.source}
                context={w.context}
                onEvent={(e) => props.onWidgetEvent(e, w.title, w.id)}
              />
            ))}

            {lesson.exercise && (
              <ExerciseCard
                // One editor per exercise: moving lessons builds a new one
                // rather than re-pointing the old one at different code.
                key={lesson.exercise.id}
                exercise={lesson.exercise}
                lessonId={lesson.id}
                run={props.exerciseRun}
                check={props.widget?.slot === "exercise" ? props.widget : null}
                onWidgetEvent={onWidgetEvent}
                onSubmit={props.onSubmitExercise}
                onAskTutor={props.onAskTutor}
              />
            )}

            {noting && (
              <div className="play-note-card ui-rise">
                <label className="ui-label" htmlFor="lesson-note">
                  Note on lesson {lesson.id}
                </label>
                <textarea
                  id="lesson-note"
                  className="ui-textarea"
                  rows={3}
                  autoFocus
                  value={draft}
                  maxLength={2000}
                  placeholder="What you want to remember from this."
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && draft.trim()) {
                      props.onNote(lesson.id, draft.trim());
                      setDraft("");
                      setNoting(false);
                      setFlash("Saved to your notes");
                    }
                  }}
                />
                <div className="play-note-actions">
                  <button type="button" className="ui-btn ghost sm" onClick={() => setNoting(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="ui-btn primary sm"
                    disabled={!draft.trim()}
                    onClick={() => {
                      props.onNote(lesson.id, draft.trim());
                      setDraft("");
                      setNoting(false);
                      setFlash("Saved to your notes");
                    }}
                  >
                    Save note
                  </button>
                </div>
              </div>
            )}

            {nextId !== null ? (
              <button type="button" className="play-upnext" onClick={() => props.onNavigate(nextId)}>
                <span className="play-upnext-text">
                  <span className="ui-kicker">Up next · Lesson {nextId}</span>
                  <strong>{props.titleOf(nextId) ?? "Next lesson"}</strong>
                </span>
                <span className="play-upnext-go" aria-hidden="true">
                  <ArrowRightIcon size={18} weight="bold" />
                </span>
              </button>
            ) : (
              <div className="play-upnext end">
                <span className="ui-chip-icon" aria-hidden="true">
                  <TrophyIcon size={20} weight="fill" />
                </span>
                <span className="play-upnext-text">
                  <span className="ui-kicker">The last lesson</span>
                  <strong>You have reached the end of {props.courseName}</strong>
                </span>
                <button
                  type="button"
                  className="ui-btn primary"
                  onClick={() => props.onAskTutor("Test me across the whole course, starting with what I'm least sure of.")}
                >
                  Test me on everything
                </button>
              </div>
            )}
          </div>
        )}

        {!lesson && !loading && !error && (
          <div className="ui-empty">
            <p className="ui-empty-title">{props.courseName}</p>
            <p className="ui-empty-body">Pick a lesson from the curriculum, or ask the tutor to start.</p>
          </div>
        )}
      </article>

      {selection && (
        <div
          className="play-sel"
          style={{ left: selection.x, top: selection.y }}
          role="toolbar"
          aria-label="Selected text"
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" onClick={ask}>
            <QuestionIcon size={14} weight="bold" />
            Explain this
          </button>
          <span aria-hidden="true" />
          <button type="button" onClick={keep}>
            <NotePencilIcon size={14} weight="bold" />
            Keep as note
          </button>
        </div>
      )}

      {lesson && (
        <div className="play-dock" role="toolbar" aria-label="Lesson">
          <button
            type="button"
            className="ui-icon-btn plain sm"
            disabled={prevId === null}
            onClick={() => prevId !== null && props.onNavigate(prevId)}
            aria-label="Previous lesson"
            title="Previous lesson  P"
          >
            <CaretLeftIcon size={16} weight="bold" />
          </button>
          <span className="play-dock-pos">
            {props.position.index}
            <span> / {props.position.total}</span>
          </span>
          <button
            type="button"
            className="ui-icon-btn plain sm"
            disabled={nextId === null}
            onClick={() => nextId !== null && props.onNavigate(nextId)}
            aria-label="Next lesson"
            title="Next lesson  N"
          >
            <CaretRightIcon size={16} weight="bold" />
          </button>
          <span className="play-dock-rule" aria-hidden="true" />
          <button type="button" className="ui-btn ghost sm" onClick={() => setNoting(true)} disabled={noting}>
            <NotePencilIcon size={15} />
            <span className="play-dock-label">Note</span>
          </button>
          <button type="button" className="ui-btn primary sm" onClick={() => props.onAskTutor(teachPrompt)}>
            <SparkleIcon size={14} weight="fill" />
            {props.completed ? "Test me on this" : "Teach me this"}
          </button>
        </div>
      )}

      {flash && (
        <p className="ui-toast play-flash" role="status">
          <CheckIcon size={14} weight="bold" />
          {flash}
        </p>
      )}
    </div>
  );
}

/** Matches the real lesson shape rather than spinning. */
function LessonSkeleton() {
  return (
    <div aria-hidden="true" className="play-skeleton">
      <span className="ui-skeleton" style={{ height: 210, borderRadius: 24 }} />
      {[96, 88, 92, 70, 84, 60, 90, 76].map((w, i) => (
        <span key={i} className="ui-skeleton" style={{ width: `${w}%`, height: 12 }} />
      ))}
    </div>
  );
}
