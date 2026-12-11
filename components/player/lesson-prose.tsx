"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Markdown } from "@/components/markdown";

/**
 * Where the slides fall: which slide each top-level block of the prose is on,
 * and a title per slide. Indexed like the narration's blocks, because both
 * count the same top-level elements.
 */
export interface SlidePlan {
  count: number;
  titles: string[];
  slideOf: number[];
}

/**
 * Slides break at each `##` heading; a lesson with none breaks at `###`, and a
 * lesson with neither is one slide. What comes before the first heading is
 * the opening slide.
 */
export function planSlides(blocks: Element[]): SlidePlan {
  const tag = blocks.some((b) => b.tagName === "H2") ? "H2" : blocks.some((b) => b.tagName === "H3") ? "H3" : null;
  const slideOf: number[] = [];
  const titles: string[] = [];
  // A short opening (a hook of a paragraph or two, nothing to look at) is no
  // slide on its own: it opens the first section's slide instead.
  const first = tag === null ? -1 : blocks.findIndex((b) => b.tagName === tag);
  const intro = first > 0 ? blocks.slice(0, first) : [];
  const merge = intro.length > 0 && intro.length <= 2 && intro.every((b) => b.tagName === "P");
  let at = 0;
  blocks.forEach((b, i) => {
    const breaks = tag !== null && b.tagName === tag && !(merge && i === first);
    if (breaks && i > 0) at++;
    if (titles[at] === undefined) {
      titles[at] = breaks || (merge && i === 0) ? (blocks[breaks ? i : first]!.textContent ?? "").trim() : "Start";
    }
    slideOf.push(at);
  });
  return { count: Math.max(1, at + 1), titles: titles.length ? titles : ["Start"], slideOf };
}

/**
 * The lesson body: the prose, the course's own widgets mounted where the
 * lesson places them (`:::widget <id>`), and, in slide mode, one section at a
 * time.
 *
 * The prose is sanitized HTML that React does not reconcile, so widgets go in
 * through portals into their placeholders, and slides hide blocks by
 * attribute rather than by re-rendering. The block elements themselves never
 * change, which is what keeps the narrator's highlight and the tutor's
 * passage pointer working in either mode.
 */
export function LessonProse(props: {
  content: string;
  proseRef: RefObject<HTMLDivElement | null>;
  /** Draws a course widget by id, or null for an id the lesson does not ship. */
  renderWidget: (id: string) => ReactNode;
  /** Draws a source picture by id, into its `:::figure` slot; null leaves the caption alone. */
  renderImage?: (id: string) => ReactNode;
  slides: boolean;
  slide: number;
  onPlan: (plan: SlidePlan) => void;
  /** A horizontal swipe on a touch screen, in slide mode: +1 forward, -1 back. */
  onSwipe?: (dir: 1 | -1) => void;
}) {
  const { slides, slide, onPlan } = props;
  const [targets, setTargets] = useState<{ id: string; el: HTMLElement }[]>([]);
  const [pictures, setPictures] = useState<{ id: string; el: HTMLElement }[]>([]);
  const [plan, setPlan] = useState<SlidePlan | null>(null);
  const onPlanRef = useRef(onPlan);
  onPlanRef.current = onPlan;

  const rendered = useCallback((root: HTMLDivElement) => {
    setTargets(
      Array.from(root.querySelectorAll<HTMLElement>(":scope > .md-widget[data-widget]"))
        .map((el) => ({ id: el.dataset.widget ?? "", el }))
        .filter((t) => t.id),
    );
    // Pictures are numbered here, in reading order, rather than by a CSS
    // counter: slides hide blocks, and hidden blocks do not count.
    const figures = Array.from(root.querySelectorAll<HTMLElement>(":scope > .md-figure[data-figure]"));
    figures.forEach((f, i) => f.querySelector("figcaption")?.setAttribute("data-n", String(i + 1)));
    setPictures(
      figures
        .map((f) => ({ id: f.dataset.figure ?? "", el: f.querySelector<HTMLElement>(":scope > .md-figure-media")! }))
        .filter((t) => t.id && t.el),
    );
    const next = planSlides(Array.from(root.children));
    setPlan(next);
    onPlanRef.current(next);
  }, []);

  // Show one slide's blocks. The attribute is the whole mechanism: the blocks
  // stay in the document, numbered as before, and the CSS hides the rest.
  useEffect(() => {
    const root = props.proseRef.current?.querySelector(":scope > .prose");
    if (!root || !plan) return;
    const blocks = Array.from(root.children) as HTMLElement[];
    blocks.forEach((b, i) => b.toggleAttribute("data-off", slides && plan.slideOf[i] !== slide));
    if (slides) {
      // Replay the entrance on the blocks just shown.
      root.classList.remove("is-turning");
      void (root as HTMLElement).offsetWidth;
      root.classList.add("is-turning");
    } else {
      root.classList.remove("is-turning");
    }
  }, [slides, slide, plan, props.proseRef]);

  const start = useRef<{ x: number; y: number } | null>(null);
  const down = (e: PointerEvent) => {
    start.current = slides && e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
  };
  const up = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) props.onSwipe?.(dx < 0 ? 1 : -1);
  };

  return (
    <div
      className="play-prose"
      ref={props.proseRef}
      data-slides={slides || undefined}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={() => (start.current = null)}
    >
      <Markdown onRendered={rendered}>{props.content}</Markdown>
      {targets.map((t) => {
        const node = props.renderWidget(t.id);
        return node ? createPortal(node, t.el, t.id) : null;
      })}
      {props.renderImage &&
        pictures.map((t) => {
          const node = props.renderImage!(t.id);
          return node ? createPortal(node, t.el, `img-${t.id}`) : null;
        })}
    </div>
  );
}
