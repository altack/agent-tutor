import Link from "next/link";
import { ArrowRightIcon, BookOpenIcon, ClockIcon } from "@phosphor-icons/react/dist/ssr";
import { Cover } from "@/components/ui/cover";
import type { CourseCard, ResumeCard, TagCount } from "@/lib/discovery";
import { paletteFor } from "@/lib/brand/cover";
import { hours, percent, plural, price } from "@/lib/format";

const LEVEL: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

/** Subject hint for the artwork: everything we know about the course, as text. */
export const subjectOf = (c: Pick<CourseCard, "name" | "tags" | "description">) =>
  `${c.name} ${c.tags.join(" ")} ${c.description}`;

export function CourseTile({ course, shape }: { course: CourseCard; shape?: "wide" | "square" }) {
  return (
    <Link href={`/courses/${course.slug}`} className="tile">
      <Cover seed={course.slug} subject={subjectOf(course)} shape={shape} />
      <div className="stack-2">
        <h3 className="tile-title clamp-2">{course.name}</h3>
        <p className="tile-desc clamp-2">{course.description}</p>
        {/* Three items, sized to stay on one line at the tile's narrowest
            column. A fourth wraps, and a wrapped row starts with a dangling
            separator. Price only appears when there is one to state. */}
        <div className="meta micro">
          <span>{LEVEL[course.difficulty]}</span>
          <span>{plural(course.totalLessons, "lesson")}</span>
          {course.estimatedHours ? (
            <span>{hours(course.estimatedHours)}</span>
          ) : course.price > 0 ? (
            <span style={{ color: "var(--ink)" }}>{price(course.price)}</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

/** The compact form: a numbered row in a hairline list, for breadth. */
export function CourseRow({ course, index }: { course: CourseCard; index: number }) {
  return (
    <Link href={`/courses/${course.slug}`} className="listing-row">
      <span className="listing-index">{String(index + 1).padStart(2, "0")}</span>
      <span>
        <span className="listing-title">{course.name}</span>
        <span className="micro faint" style={{ display: "block", marginTop: 2 }}>
          {course.creatorName} · {plural(course.totalLessons, "lesson")}
        </span>
      </span>
      <span className="micro faint">{hours(course.estimatedHours)}</span>
    </Link>
  );
}

export function ResumeList({ items }: { items: ResumeCard[] }) {
  return (
    <div className="resume">
      {items.map((c) => {
        const pct = percent(c.done, c.totalLessons);
        return (
          <Link key={c.id} href={`/learn/${c.id}`} className="resume-item">
            <Cover seed={c.slug} subject={subjectOf(c)} shape="square" />
            <span className="resume-meta">
              <span className="resume-title truncate">{c.name}</span>
              <span className="micro faint">
                {c.done === 0
                  ? `Not started · ${plural(c.totalLessons, "lesson")}`
                  : `Lesson ${c.currentLesson} of ${c.totalLessons} · ${pct}%`}
              </span>
              <span className="progress" aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </span>
            </span>
            <ArrowRightIcon size={16} className="resume-go" />
          </Link>
        );
      })}
    </div>
  );
}

export function CategoryStrip({ tags }: { tags: TagCount[] }) {
  return (
    <div className="cats">
      {tags.map((t) => {
        const p = paletteFor(t.tag, t.tag);
        return (
          <Link key={t.tag} href={`/courses?tag=${encodeURIComponent(t.tag)}`} className="cat">
            <span
              className="cat-swatch"
              aria-hidden="true"
              style={{ background: p.bg, boxShadow: `inset 0 0 0 2px ${p.a1}` }}
            />
            <span className="cat-name">{t.tag}</span>
            <span className="cat-count">{plural(t.count, "course")}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Loading shape that matches a tile grid rather than a spinner. */
export function TileSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="tile-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div className="tile" key={i}>
          <div className="skeleton skeleton-media" />
          <div className="stack-2">
            <div className="skeleton skeleton-line" style={{ width: "82%" }} />
            <div className="skeleton skeleton-line" style={{ width: "58%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyDiscovery({ heading, body, action }: { heading: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <BookOpenIcon size={22} style={{ color: "var(--ink-3)" }} />
      <h3 className="title-s">{heading}</h3>
      <p className="small dim" style={{ maxWidth: "46ch" }}>
        {body}
      </p>
      {action}
    </div>
  );
}

export function LevelClock({ minutes }: { minutes: number }) {
  return (
    <span className="row" style={{ gap: 5 }}>
      <ClockIcon size={13} />
      {minutes}m
    </span>
  );
}
