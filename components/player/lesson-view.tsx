"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ArticleIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChalkboardTeacherIcon,
  CheckIcon,
  NotePencilIcon,
  PresentationIcon,
  QuestionIcon,
  SparkleIcon,
  SpeakerHighIcon,
  TrophyIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { WidgetEvent } from "@/components/arrow-island";
import { FigureFrame } from "@/components/figure-frame";
import { LessonHero } from "@/components/player/lesson-hero";
import { SourcePicture } from "./source-picture";
import { LessonProse, type SlidePlan } from "@/components/player/lesson-prose";
import { Checkpoint } from "@/components/player/checkpoint";
import { checkScore, sharedAnswersMessage } from "@/lib/course/shared-answers";
import { CHECKPOINT } from "@/lib/course/check-result";
import { markLessonCheckShared, saveLessonCheck } from "@/app/actions/progress";
import { ExerciseCard, type ExerciseRun } from "@/components/player/exercise-card";
import { FinishedIsland, Island } from "@/components/player/island";
import { Narrator, type NarratorControl } from "@/components/player/narrator";
import { fetchLesson, type LessonView as Lesson } from "@/app/actions/course";
import type { PassagePoint, WidgetMount } from "@/components/session-shell";
import { normalizePassage, passageLead } from "@/lib/course/passage";
import { placedWidgets } from "@/lib/markdown/lesson-markdown";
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
  /** The tutor has said something in this session (not just been opened). */
  tutorStarted: boolean;
  /** A passage to bring into view once its lesson is on screen. */
  point: PassagePoint | null;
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

/**
 * The element on screen that holds a quoted passage: the top-level block, or
 * the list item or table row inside it, so a quote from one bullet lights that
 * bullet and not the whole list. Falls back to the quote's first words when
 * the whole of it spans two blocks.
 */
function passageElement(root: HTMLElement | null, quote: string): HTMLElement | null {
  const prose = root?.querySelector(":scope > .prose");
  if (!prose) return null;
  const blocks = Array.from(prose.children) as HTMLElement[];
  const has = (el: Element, q: string) => normalizePassage(el.textContent ?? "").includes(q);
  for (const q of [normalizePassage(quote), passageLead(quote)]) {
    if (!q) continue;
    const block = blocks.find((b) => has(b, q));
    if (!block) continue;
    const part = Array.from(block.querySelectorAll<HTMLElement>("li, tr")).find((el) => has(el, q));
    return part ?? block;
  }
  return null;
}

interface Selection {
  text: string;
  x: number;
  y: number;
  /** The lesson block the selection starts in, when the narration can start there. */
  from: number | null;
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
  const narrator = useRef<NarratorControl>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // Slide mode: one section of the lesson at a time. The choice is the
  // learner's and outlives the lesson; read after mount so the server render
  // and the first client render agree.
  const [slides, setSlides] = useState(false);
  const [slide, setSlide] = useState(0);
  const [plan, setPlan] = useState<SlidePlan | null>(null);
  useEffect(() => {
    setSlides(window.localStorage.getItem(MODE_KEY) === "slides");
  }, []);
  const toggleSlides = () => {
    setSlides((on) => {
      window.localStorage.setItem(MODE_KEY, on ? "page" : "slides");
      return !on;
    });
    setSlide(0);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  // A course widget's answer stays with the learner until they choose to
  // share it: built into every lesson, an automatic turn per answer would be
  // the tutor interrupting, and a bill nobody asked for.
  // Every answer is kept, so sharing a multi-round check sends what was
  // missed, not only the final score.
  const [held, setHeld] = useState<Record<string, { answers: unknown[]; result?: unknown }>>({});
  // The same answers, readable at the moment a check finishes: events can
  // arrive faster than a render, and the save must include the last answer.
  const answersRef = useRef<Record<string, unknown[]>>({});
  // A finished check is saved; sharing it afterwards waits for that save.
  const savesRef = useRef<Record<string, Promise<void>>>({});
  // Checks finished on an earlier visit, which the learner chose to redo or
  // talked over with the tutor during this one.
  const [redo, setRedo] = useState<Set<string>>(() => new Set());
  const [sharedNow, setSharedNow] = useState<Set<string>>(() => new Set());

  const scrollRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);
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
    setSlide(0);
    setPlan(null);
    setHeld({});
    answersRef.current = {};
    savesRef.current = {};
    setRedo(new Set());
    setSharedNow(new Set());
    scrollRef.current?.scrollTo({ top: 0 });
  }, [lessonId]);

  // The tutor pointed at a passage, or the learner followed one of its cards.
  // Waits for that lesson's body to be on screen, then scrolls to it once.
  const pointed = useRef(0);
  const point = props.point;
  useEffect(() => {
    if (!point || point.key === pointed.current || loading || lesson?.id !== point.lessonId) return;
    const frame = requestAnimationFrame(() => {
      pointed.current = point.key;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const target = point.quote ? passageElement(proseRef.current, point.quote) : null;
      if (!target) {
        if (slides) setSlide(0);
        scrollRef.current?.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
        return;
      }
      if (slides) turnTo(target);
      target.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      target.removeAttribute("data-pointed");
      void target.offsetWidth; // restart the highlight when pointed at twice
      target.setAttribute("data-pointed", "");
      window.setTimeout(() => target.removeAttribute("data-pointed"), 2600);
    });
    return () => cancelAnimationFrame(frame);
  }, [point, loading, lesson]); // eslint-disable-line react-hooks/exhaustive-deps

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
        from: narrator.current?.blockOf(range.startContainer) ?? null,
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
  const listen = () => {
    if (selection?.from == null) return;
    narrator.current?.playFrom(selection.from);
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

  const lastSlide = (plan?.count ?? 1) - 1;
  const onFirst = !slides || slide === 0;
  const onLast = !slides || slide >= lastSlide;
  const go = (to: number) => {
    const next = Math.min(Math.max(to, 0), lastSlide);
    if (next === slide) return;
    setSlide(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  /** Turn to the slide that holds this element of the prose. */
  function turnTo(el: Element) {
    const prose = proseRef.current?.querySelector(":scope > .prose");
    if (!prose || !plan) return;
    let top: Element | null = el;
    while (top && top.parentElement !== prose) top = top.parentElement;
    const i = top ? Array.from(prose.children).indexOf(top) : -1;
    if (i >= 0 && plan.slideOf[i] !== undefined) setSlide(plan.slideOf[i]!);
  }

  // Arrow keys turn slides, unless the learner is typing or inside a widget.
  useEffect(() => {
    if (!slides) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable], .play-editor, .play-island, .monaco-editor")) return;
      e.preventDefault();
      go(slide + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const placed = lesson ? new Set(placedWidgets(lesson.content)) : new Set<string>();
  // The lesson the check belongs to: the one on screen, not one still loading.
  const checkKey = (checkId: string) => ({ courseId: props.courseId, lessonId: lesson?.id ?? lessonId, checkId });
  const markShared = (checkId: string) => {
    setSharedNow((s) => new Set(s).add(checkId));
    void (savesRef.current[checkId] ?? Promise.resolve())
      .then(() => markLessonCheckShared(checkKey(checkId)))
      .catch(() => {});
  };
  const finishCheck = (checkId: string, answers: unknown[], result: unknown) => {
    savesRef.current[checkId] = saveLessonCheck({ ...checkKey(checkId), answers, result }).catch((err) => {
      console.warn(`could not save check ${checkId}`, err);
    });
  };

  const courseWidget = (w: Lesson["widgets"][number]) => {
    // Finished on an earlier visit. The widget would start blank, so it stays
    // closed and says so until the learner asks to do it again.
    const before = lesson?.checks[w.id];
    if (before && !redo.has(w.id)) {
      return (
        <FinishedIsland
          key={w.id}
          title={w.title}
          score={checkScore(before.result)}
          shared={before.shared || sharedNow.has(w.id)}
          onAgain={() => setRedo((s) => new Set(s).add(w.id))}
          onShare={() => {
            props.onAskTutor(sharedAnswersMessage(w.title, before.answers, before.result));
            markShared(w.id);
          }}
        />
      );
    }
    return courseIsland(w);
  };
  const courseIsland = (w: Lesson["widgets"][number]) => (
    <Island
      key={w.id}
      kind="course"
      title={w.title}
      label="Part of this lesson"
      source={w.source}
      context={w.context}
      onEvent={(e) => {
        if (e.type === "answer") {
          answersRef.current[w.id] = [...(answersRef.current[w.id] ?? []), e.data];
          setHeld((h) => ({ ...h, [w.id]: { ...h[w.id], answers: [...(h[w.id]?.answers ?? []), e.data] } }));
        } else if (e.type === "complete") {
          finishCheck(w.id, answersRef.current[w.id] ?? [], e.data);
          setHeld((h) => ({ ...h, [w.id]: { answers: h[w.id]?.answers ?? [], result: e.data } }));
        } else if (e.type === "error") {
          // The course shipped this check; the tutor cannot repair it, so a
          // report would only be a billed turn the learner never asked for.
          // The card shows the failure, and the learner can still ask.
          console.warn(`course widget ${w.id} failed: ${e.data}`);
        } else {
          props.onWidgetEvent(e, w.title, w.id);
        }
      }}
      foot={
        held[w.id] ? (
          <span className="play-island-share">
            <span>
              {held[w.id]!.result !== undefined
                ? "Done. Want to talk it over?"
                : `${held[w.id]!.answers.length} answered so far. Share them whenever you like.`}
            </span>
            <button
              type="button"
              className="ui-btn ghost sm"
              onClick={() => {
                const { answers, result } = held[w.id]!;
                // Sent as what the learner would have typed: a list they can
                // read in the dock, not the widget's raw payload.
                props.onAskTutor(sharedAnswersMessage(w.title, answers, result));
                if (result !== undefined) markShared(w.id);
                answersRef.current[w.id] = [];
                setHeld(({ [w.id]: _, ...rest }) => rest);
              }}
            >
              <ChalkboardTeacherIcon size={14} weight="fill" /> Talk it over with your tutor
            </button>
          </span>
        ) : (
          "Try it. Your answer stays here unless you share it."
        )
      }
    />
  );
  // One button, three jobs. It used to always say "Teach me lesson N", which
  // the tutor read as "start over" when it was already partway through this
  // lesson, and politely refused.
  const teach = !lesson
    ? null
    : props.completed
      ? {
          label: "Test me on this",
          title: "A harder question on this lesson",
          prompt: `Give me a harder question on lesson ${lesson.id}: ${lesson.title}`,
        }
      : props.teaching && props.tutorStarted
        ? {
            label: "Keep going",
            title: "Pick up where the tutor left off in this lesson",
            prompt: `Keep going with lesson ${lesson.id} from where we left off.`,
          }
        : {
            label: "Teach me this",
            title: "The tutor walks you through this lesson, one idea at a time",
            prompt: `Teach me lesson ${lesson.id}: ${lesson.title}`,
          };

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
                ? "Restored from earlier. Its state resets on reload, but the tutor still remembers it."
                : "Answer or explore here. The tutor sees it like a typed reply."
            }
          />
        )}

        {error && (
          <p className="play-alert" role="alert">
            <WarningCircleIcon size={16} weight="fill" />
            <span>
              <strong>Couldn't load this lesson.</strong> {error}
            </span>
          </p>
        )}

        {loading && !lesson && <LessonSkeleton />}

        {lesson && (
          <div className="play-lesson-body" key={lesson.id} data-loading={loading || undefined}>
            {onFirst && (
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
            )}

            {/* Built in advance by the builder: the lesson's idea as something
                to watch. Ahead of the prose, because the object is the mental
                model the prose then names. */}
            {/* The bar goes first, straight under the header: below a figure
                it sat out of sight, and turning slides on looked like nothing
                happened. */}
            {slides && plan && plan.count > 1 && (
              <SlideBar plan={plan} slide={slide} onGo={go} place="top" />
            )}

            {onFirst && lesson.figures.map((f) => <FigureFrame key={f.id} figure={f} />)}

            {/* Widgets the COURSE ships: part of the lesson, identical for
                every learner, so no "built for you" framing. The lesson
                places them with `:::widget <id>`; any it does not place
                follow the prose. */}
            <LessonProse
              content={lesson.content}
              proseRef={proseRef}
              slides={slides}
              slide={slide}
              onPlan={setPlan}
              onSwipe={(dir) => go(slide + dir)}
              renderWidget={(id) => {
                const w = lesson.widgets.find((x) => x.id === id);
                return w ? courseWidget(w) : null;
              }}
              renderImage={(id) => {
                const img = lesson.images.find((x) => x.id === id);
                return img ? <SourcePicture image={img} /> : null;
              }}
            />

            {slides && plan && plan.count > 1 && (
              <SlideBar plan={plan} slide={slide} onGo={go} place="bottom" nextLesson={onLast && nextId !== null ? () => props.onNavigate(nextId) : undefined} />
            )}

            {onLast && lesson.widgets.filter((w) => !placed.has(w.id)).map(courseWidget)}

            {onLast && lesson.exercise && (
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

            {onLast && lesson.checkpoint && (
              <Checkpoint
                key={`ck-${lesson.id}`}
                checkpoint={lesson.checkpoint}
                saved={lesson.checks[CHECKPOINT] ?? null}
                onAskTutor={props.onAskTutor}
                onFinish={(answers, result) => finishCheck(CHECKPOINT, answers, result)}
                onShared={() => markShared(CHECKPOINT)}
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
                  placeholder="What do you want to remember?"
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

            {!onLast ? null : nextId !== null ? (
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
                  <strong>That's the end of {props.courseName}</strong>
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
            <p className="ui-empty-body">Pick a lesson, or ask the tutor to start.</p>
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
            Save as note
          </button>
          {selection.from !== null && (
            <>
              <span aria-hidden="true" />
              <button type="button" onClick={listen}>
                <SpeakerHighIcon size={14} weight="fill" />
                Listen from here
              </button>
            </>
          )}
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
          {lesson.narration && (
            <Narrator
              // A new lesson is a new recording: nothing carries over.
              key={lesson.id}
              narration={lesson.narration}
              content={lesson.content}
              title={lesson.title}
              courseName={props.courseName}
              proseRef={proseRef}
              scrollRef={scrollRef}
              control={narrator}
              onBlock={(i) => {
                if (slides && plan?.slideOf[i] !== undefined && plan.slideOf[i] !== slide) setSlide(plan.slideOf[i]!);
              }}
            />
          )}
          <button
            type="button"
            className="ui-btn ghost sm"
            onClick={toggleSlides}
            aria-pressed={slides}
            aria-label={slides ? "Read as one page" : "Read as slides"}
            title={slides ? "Read as one page" : "Read as slides, one section at a time"}
          >
            {slides ? <ArticleIcon size={16} /> : <PresentationIcon size={16} />}
            <span className="play-dock-label">{slides ? "Page" : "Slides"}</span>
          </button>
          <button type="button" className="ui-btn ghost sm" onClick={() => setNoting(true)} disabled={noting}>
            <NotePencilIcon size={15} />
            <span className="play-dock-label">Note</span>
          </button>
          {teach && (
            <button
              type="button"
              className="ui-btn primary sm"
              title={teach.title}
              onClick={() => props.onAskTutor(teach.prompt)}
            >
              <SparkleIcon size={14} weight="fill" />
              {teach.label}
            </button>
          )}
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

const MODE_KEY = "agent-tutor:lesson-mode";

/**
 * Where the reader is among the slides, and the way on. The bottom bar's
 * forward button becomes "Next lesson" on the last slide.
 */
function SlideBar(props: {
  plan: SlidePlan;
  slide: number;
  onGo: (slide: number) => void;
  place: "top" | "bottom";
  nextLesson?: () => void;
}) {
  const { plan, slide, onGo } = props;
  const last = plan.count - 1;
  if (props.place === "top") {
    return (
      <nav className="play-slidebar top" aria-label="Slides">
        <span className="play-slide-title">{plan.titles[slide] || "Start"}</span>
        <span className="play-slide-dots">
          {plan.titles.map((t, i) => (
            <button
              key={i}
              type="button"
              className={i === slide ? "on" : i < slide ? "seen" : undefined}
              aria-label={`Slide ${i + 1}: ${t || "Start"}`}
              aria-current={i === slide ? "step" : undefined}
              onClick={() => onGo(i)}
            />
          ))}
        </span>
        <span className="play-slide-count">
          {slide + 1} / {plan.count}
        </span>
      </nav>
    );
  }
  return (
    <nav className="play-slidebar bottom" aria-label="Slide controls">
      <button type="button" className="ui-btn ghost sm" disabled={slide === 0} onClick={() => onGo(slide - 1)}>
        <CaretLeftIcon size={14} weight="bold" /> Back
      </button>
      {slide < last ? (
        <button type="button" className="ui-btn primary sm" onClick={() => onGo(slide + 1)}>
          {plan.titles[slide + 1] ? <span className="play-slide-next">{plan.titles[slide + 1]}</span> : "Next"}
          <CaretRightIcon size={14} weight="bold" />
        </button>
      ) : props.nextLesson ? (
        <button type="button" className="ui-btn primary sm" onClick={props.nextLesson}>
          Next lesson <CaretRightIcon size={14} weight="bold" />
        </button>
      ) : (
        <span />
      )}
    </nav>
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
