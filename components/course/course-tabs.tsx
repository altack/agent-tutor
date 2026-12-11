"use client";

import { useEffect, useRef, useState } from "react";

export type CourseTab = "lessons" | "audio";

const TABS: CourseTab[] = ["lessons", "audio"];

/**
 * The owner's course page in two tabs: the lessons as a learner sees them,
 * and their audio. Both panels are rendered on the server; switching is
 * instant and keeps `?tab=audio` in the address so a link can open it.
 */
export function CourseTabs({
  initial,
  lessons,
  audio,
  lessonCount,
  audioLabel,
  audioLive,
}: {
  initial: CourseTab;
  lessons: React.ReactNode;
  audio: React.ReactNode;
  lessonCount: number;
  audioLabel: string;
  audioLive: boolean;
}) {
  const [tab, setTab] = useState<CourseTab>(initial);
  const refs = useRef<Record<CourseTab, HTMLButtonElement | null>>({ lessons: null, audio: null });

  // Older links point at #audio.
  useEffect(() => {
    if (window.location.hash === "#audio") setTab("audio");
  }, []);

  const pick = (next: CourseTab, focus = false) => {
    setTab(next);
    if (focus) refs.current[next]?.focus();
    const url = new URL(window.location.href);
    if (next === "audio") url.searchParams.set("tab", "audio");
    else url.searchParams.delete("tab");
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = TABS.indexOf(tab);
    pick(TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!, true);
  };

  return (
    <>
      <div className="ui-segmented cp-tabs" role="tablist" aria-label="Course" onKeyDown={onKey}>
        <button
          ref={(el) => {
            refs.current.lessons = el;
          }}
          type="button"
          role="tab"
          id="cp-tab-lessons"
          aria-selected={tab === "lessons"}
          aria-controls="cp-panel-lessons"
          tabIndex={tab === "lessons" ? 0 : -1}
          onClick={() => pick("lessons")}
        >
          Lessons <span className="cp-tab-n">{lessonCount}</span>
        </button>
        <button
          ref={(el) => {
            refs.current.audio = el;
          }}
          type="button"
          role="tab"
          id="cp-tab-audio"
          aria-selected={tab === "audio"}
          aria-controls="cp-panel-audio"
          tabIndex={tab === "audio" ? 0 : -1}
          onClick={() => pick("audio")}
        >
          {audioLive ? <span className="aud-pulse cp-tab-live" aria-hidden="true" /> : null}
          Audio <span className="cp-tab-n">{audioLabel}</span>
        </button>
      </div>
      <div role="tabpanel" id="cp-panel-lessons" aria-labelledby="cp-tab-lessons" hidden={tab !== "lessons"}>
        {lessons}
      </div>
      <div role="tabpanel" id="cp-panel-audio" aria-labelledby="cp-tab-audio" hidden={tab !== "audio"}>
        {audio}
      </div>
    </>
  );
}
