import type { ReactNode } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import type { Shape } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";

/**
 * The top of a lesson: where it sits, what it is called, what it promises.
 * Shared by the player and Studio's preview, so the preview cannot drift.
 */
export function LessonHero({
  shape,
  phaseTitle,
  lessonId,
  minutes,
  title,
  objectives,
  badges,
}: {
  shape: Shape;
  phaseTitle: string;
  lessonId: number;
  minutes: number;
  title: string;
  objectives: string[];
  badges?: ReactNode;
}) {
  return (
    <header className="play-hero">
      <CourseArt shape={shape} className="play-hero-art a" />
      <CourseArt shape={shape === "burst" ? "clover" : "burst"} className="play-hero-art b" />
      <div className="play-hero-meta">
        <span className="play-hero-phase">{phaseTitle}</span>
        <span>
          Lesson {lessonId} · {minutes} min
        </span>
      </div>
      <h1 className="play-hero-title">{title}</h1>
      {badges ? <div className="play-hero-badges">{badges}</div> : null}
      {objectives.length > 0 && (
        <div className="play-objectives">
          <span className="ui-kicker">By the end you can</span>
          <ul>
            {objectives.map((o) => (
              <li key={o}>
                <span className="play-objective-tick" aria-hidden="true">
                  <CheckIcon size={10} weight="bold" />
                </span>
                <span>{o}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
