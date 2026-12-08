import type { ReactNode } from "react";
import { courseTheme } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";
import { CourseGlyph } from "@/components/ui/glyph";
import { Progress } from "@/components/ui/bits";

export interface CardCourse {
  id: string;
  slug?: string;
  name: string;
  tags?: string[];
}

export function themeOf(c: CardCourse) {
  return courseTheme(c.id, [c.name, ...(c.tags ?? [])]);
}

/**
 * The pastel course card. Presentational only: the caller decides whether it
 * is a link, a button, or neither, and passes the wrapper's props through.
 */
export function CourseCardBody({
  course,
  progress,
  progressLabel = "Progress",
  foot,
  badge,
  desc,
}: {
  course: CardCourse;
  desc?: string;
  progress?: number;
  progressLabel?: string;
  foot?: ReactNode;
  badge?: ReactNode;
}) {
  const t = themeOf(course);
  return (
    <>
      <CourseArt shape={t.shape} className="ccard-art" />
      <span className="ccard-top">
        <CourseGlyph glyph={t.glyph} />
        {badge}
      </span>
      <span className="ccard-title">{course.name}</span>
      {desc ? <span className="ccard-desc">{desc}</span> : null}
      {progress !== undefined ? (
        <span className="ccard-progress">
          <span className="ccard-label">{progressLabel}</span>
          <Progress value={progress} label={`${course.name} progress`} />
        </span>
      ) : null}
      {foot ? <span className="ccard-foot">{foot}</span> : null}
    </>
  );
}

export function cardClass(course: CardCourse, extra = "") {
  return `ccard tone-${themeOf(course).tone} ${extra}`;
}
