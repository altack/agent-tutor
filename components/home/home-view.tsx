"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowRightIcon,
  BookOpenTextIcon,
  CellSignalHighIcon,
  CheckIcon,
  ClockIcon,
  GraduationCapIcon,
  LinkIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SealCheckIcon,
  SparkleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { CourseCard, ResumeCard } from "@/lib/discovery";
import type { CourseOutline, HomeTotals, NextLesson } from "@/lib/discovery/home";
import { CourseCardBody, cardClass, themeOf } from "@/components/course/course-card";
import { CourseArt } from "@/components/ui/course-art";
import { CourseGlyph } from "@/components/ui/glyph";
import { Avatar, LEVEL, duration, relativeTime } from "@/components/ui/bits";

interface Draft {
  id: string;
  slug: string;
  name: string;
  currentVersion: string | null;
  totalLessons: number;
  updatedAt: string;
}

const IDEAS = [
  "Teach me enough Python to automate my weekly reports",
  "Hold a conversation in Italian before my trip in March",
  "How database indexes actually work, from first principles",
];

export function HomeView({
  firstName,
  resume,
  next,
  outlines,
  totals,
  recommended,
  drafts,
}: {
  firstName: string;
  resume: ResumeCard[];
  next: NextLesson[];
  outlines: CourseOutline[];
  totals: HomeTotals;
  recommended: CourseCard[];
  drafts: Draft[];
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(resume[0]?.id ?? recommended[0]?.id ?? null);

  const selected = useMemo(() => {
    const r = resume.find((c) => c.id === selectedId);
    if (r) return { course: r as CourseCard, resume: r };
    const c = recommended.find((c) => c.id === selectedId);
    return c ? { course: c, resume: null } : null;
  }, [resume, recommended, selectedId]);

  // With the cd column stacked under the page, selecting means scrolling
  // away from the card, so a card simply opens the course instead.
  const pick = (id: string) => {
    if (window.matchMedia("(max-width: 1180px)").matches) router.push(`/learn/${id}`);
    else setSelectedId(id);
  };

  const greeting = resume.length
    ? next.find((n) => n.state !== "finished")
      ? "Pick up where you left off."
      : "Every course finished. Time for a new one?"
    : "What would you like to learn first?";

  return (
    <div className="split">
      <div className="pg">
        <header className="pg-head ui-rise">
          <div>
            <h1 className="pg-title">Hi, {firstName}</h1>
            <p className="pg-sub">{greeting}</p>
          </div>
          <div className="pg-actions">
            <Link href="/courses" className="ui-icon-btn" aria-label="Search courses" title="Search courses">
              <MagnifyingGlassIcon size={18} />
            </Link>
            <Link href="/create" className="ui-btn primary">
              <PlusIcon size={16} weight="bold" />
              New course
            </Link>
          </div>
        </header>

        {resume.length ? <Stats totals={totals} /> : <StartCard />}

        {resume.length ? (
          <section className="pg-sec" aria-labelledby="h-continue">
            <div className="pg-sec-head">
              <h2 className="pg-sec-title" id="h-continue">Continue learning</h2>
            </div>
            <div className="home-cards ui-stagger">
              {resume.map((c) => {
                const pct = c.totalLessons ? c.done / c.totalLessons : 0;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={cardClass(c, "home-card")}
                    aria-pressed={selectedId === c.id}
                    onClick={() => pick(c.id)}
                    onDoubleClick={() => router.push(`/learn/${c.id}`)}
                  >
                    <CourseCardBody
                      course={c}
                      progress={pct}
                      foot={
                        <>
                          <span>
                            {c.done >= c.totalLessons && c.totalLessons > 0
                              ? "Finished"
                              : c.done === 0
                                ? "Not started"
                                : `Lesson ${c.currentLesson} of ${c.totalLessons}`}
                          </span>
                          <span className="ccard-pct">{Math.round(pct * 100)}%</span>
                        </>
                      }
                    />
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {next.length ? (
          <section className="pg-sec" aria-labelledby="h-next">
            <div className="pg-sec-head">
              <h2 className="pg-sec-title" id="h-next">Up next</h2>
            </div>
            <ul className="home-list ui-stagger">
              {next.map((n) => {
                const course = resume.find((c) => c.id === n.courseId)!;
                const t = themeOf(course);
                return (
                  <li key={n.courseId}>
                    <Link href={`/learn/${n.courseId}`} className="home-row">
                      <span className={`home-row-icon tone-${t.tone}`}>
                        <CourseGlyph glyph={t.glyph} size="sm" />
                      </span>
                      <span className="home-row-main">
                        <span className="home-row-title">{n.title}</span>
                        <span className="home-row-sub">
                          {course.name} · Lesson {n.lessonId}
                        </span>
                      </span>
                      <span className="home-row-metric">
                        <b>{n.minutes ? `${n.minutes} min` : "—"}</b>
                        <small>Length</small>
                      </span>
                      <span
                        className={`ui-badge ${n.state === "finished" ? "ok" : n.state === "in-progress" ? "tone-lav" : "tone-peach"}`}
                      >
                        {n.state === "finished" ? "Completed" : n.state === "in-progress" ? "In progress" : "Up next"}
                      </span>
                      <ArrowRightIcon className="home-row-go" size={16} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {drafts.length ? (
          <section className="pg-sec" aria-labelledby="h-drafts">
            <div className="pg-sec-head">
              <h2 className="pg-sec-title" id="h-drafts">In the works</h2>
              <Link href="/studio" className="pg-sec-link">
                Open Studio <ArrowRightIcon size={14} />
              </Link>
            </div>
            <ul className="home-list">
              {drafts.map((d) => {
                const t = themeOf(d);
                return (
                  <li key={d.id}>
                    <Link href={d.currentVersion ? `/studio/${d.id}` : `/build/${d.id}`} className="home-row">
                      <span className={`home-row-icon tone-${t.tone}`}>
                        <CourseGlyph glyph={t.glyph} size="sm" />
                      </span>
                      <span className="home-row-main">
                        <span className="home-row-title">{d.name}</span>
                        <span className="home-row-sub">Edited {relativeTime(d.updatedAt)}</span>
                      </span>
                      <span className="home-row-metric">
                        <b>{d.totalLessons || "—"}</b>
                        <small>Lessons</small>
                      </span>
                      <span className={`ui-badge ${d.currentVersion ? "tone-sky" : "warn"}`}>
                        {d.currentVersion ? "Not published" : "Not built"}
                      </span>
                      <ArrowRightIcon className="home-row-go" size={16} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {recommended.length ? (
          <section className="pg-sec" aria-labelledby="h-rec">
            <div className="pg-sec-head">
              <h2 className="pg-sec-title" id="h-rec">{resume.length ? "Recommended for you" : "Popular right now"}</h2>
              <Link href="/courses" className="pg-sec-link">
                Explore all <ArrowRightIcon size={14} />
              </Link>
            </div>
            <div className="home-cards ui-stagger">
              {recommended.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cardClass(c, "home-card")}
                  aria-pressed={selectedId === c.id}
                  onClick={() => (window.matchMedia("(max-width: 1180px)").matches ? router.push(`/courses/${c.slug}`) : setSelectedId(c.id))}
                >
                  <CourseCardBody
                    course={c}
                    foot={
                      <>
                        <span>{LEVEL[c.difficulty]}</span>
                        <span>{c.totalLessons} lessons</span>
                      </>
                    }
                  />
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <aside className="split-aside" aria-label="Course details">
        <div className="split-aside-inner">
          {selected ? (
            <Detail
              key={selected.course.id}
              course={selected.course}
              resume={selected.resume}
              outline={outlines.find((o) => o.courseId === selected.course.id) ?? null}
            />
          ) : (
            <div className="ui-empty">
              <p className="ui-empty-title">Nothing selected</p>
              <p className="ui-empty-body">Pick a course to see what it covers.</p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function Stats({ totals }: { totals: HomeTotals }) {
  const hours = totals.minutesLearned / 60;
  const time =
    totals.minutesLearned < 60
      ? { v: String(totals.minutesLearned), u: "min" }
      : { v: hours < 10 ? hours.toFixed(1).replace(/\.0$/, "") : String(Math.round(hours)), u: "h" };
  const pct = totals.lessonsTotal ? Math.round((totals.lessonsDone / totals.lessonsTotal) * 100) : 0;
  return (
    <section className="home-stats ui-rise" aria-label="Your progress">
      <div className="home-stat">
        <ClockIcon size={22} weight="fill" />
        <p className="home-stat-value">
          {time.v}
          <span>{time.u}</span>
        </p>
        <p className="home-stat-label">Time learned</p>
        <p className="home-stat-note">Estimated, from finished lessons</p>
      </div>
      <div className="home-stat">
        <SealCheckIcon size={22} weight="fill" />
        <p className="home-stat-value">
          {totals.lessonsDone}
          <span>/{totals.lessonsTotal}</span>
        </p>
        <p className="home-stat-label">Lessons completed</p>
        <p className="home-stat-note">{pct}% of your courses</p>
      </div>
      <div className="home-stat">
        <GraduationCapIcon size={22} weight="fill" />
        <p className="home-stat-value">{totals.coursesFinished}</p>
        <p className="home-stat-label">Courses completed</p>
        <p className="home-stat-note">{totals.coursesActive} in progress</p>
      </div>
    </section>
  );
}

function StartCard() {
  return (
    <section className="home-start tone-lav ui-rise" aria-labelledby="h-start">
      <CourseArt shape="clover" className="home-start-art a" />
      <CourseArt shape="burst" className="home-start-art b" />
      <div className="home-start-body">
        <span className="ui-badge tone-lav lg">
          <SparkleIcon size={13} weight="fill" /> Built from your material
        </span>
        <h2 id="h-start">What do you want to learn?</h2>
        <p>Describe the goal and hand over what you have. You get a course written from it, and a tutor that teaches it one idea at a time.</p>
        <form action="/create" className="home-start-form">
          <label className="sr-only" htmlFor="start-goal">Your goal</label>
          <input id="start-goal" name="goal" className="ui-input" placeholder="e.g. Understand how React renders" autoComplete="off" />
          <button type="submit" className="ui-btn primary lg">Start</button>
        </form>
        <div className="home-start-ideas">
          {IDEAS.map((i) => (
            <Link key={i} href={`/create?goal=${encodeURIComponent(i)}`} className="ui-tag">
              {i}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Detail({
  course,
  resume,
  outline,
}: {
  course: CourseCard;
  resume: ResumeCard | null;
  outline: CourseOutline | null;
}) {
  const t = themeOf(course);
  const [copied, setCopied] = useState(false);
  const finished = resume && resume.totalLessons > 0 && resume.done >= resume.totalLessons;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/courses/${course.slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: nothing to undo */
    }
  };

  return (
    <article className={`cd tone-${t.tone} ui-rise`}>
      <div className="cd-top">
        <span className="ui-badge">{LEVEL[course.difficulty]}</span>
        <button type="button" className="ui-icon-btn" onClick={copy} aria-label="Copy course link" title={copied ? "Copied" : "Copy course link"}>
          {copied ? <CheckIcon size={17} /> : <LinkIcon size={17} />}
        </button>
      </div>
      <h2 className="cd-title">{course.name}</h2>
      <p className="cd-desc">{course.description}</p>

      {course.tags.length ? (
        <div className="cd-block">
          <p className="cd-label">Take-away skills</p>
          <div className="cd-tags">
            {course.tags.slice(0, 5).map((tag) => (
              <span key={tag} className="ui-tag">{tag}</span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="cd-block">
        <p className="cd-label">Created by</p>
        <span className="cd-creator">
          <Avatar name={course.creatorName} size={30} />
          {course.creatorName}
        </span>
      </div>

      <ul className="cd-facts">
        <li>
          <CellSignalHighIcon size={22} />
          <span><b>{LEVEL[course.difficulty]}</b><small>Level</small></span>
        </li>
        <li>
          <ClockIcon size={22} />
          <span><b>{duration(course.estimatedHours, course.totalLessons, outline?.minutes)}</b><small>Duration</small></span>
        </li>
        <li>
          <BookOpenTextIcon size={22} />
          <span><b>{course.totalLessons} lessons</b><small>{course.totalPhases} {course.totalPhases === 1 ? "part" : "parts"}</small></span>
        </li>
      </ul>

      {outline ? (
        <div className="cd-block">
          <p className="cd-label">Your path</p>
          <ol className="cd-path">
            {outline.phases.map((p, i) => (
              <li key={i} data-done={p.done === p.lessons || undefined} data-started={p.done > 0 || undefined}>
                <span className="cd-path-dot">{p.done === p.lessons ? <CheckIcon size={11} weight="bold" /> : null}</span>
                <span className="cd-path-title">{p.title}</span>
                <span className="cd-path-count">{p.done}/{p.lessons}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="cd-actions">
        {resume ? (
          <Link href={`/learn/${course.id}`} className="ui-btn primary">
            {finished ? "Review course" : resume.done ? "Continue lesson" : "Start course"}
          </Link>
        ) : (
          <Link href={`/courses/${course.slug}`} className="ui-btn primary">
            View course
          </Link>
        )}
        <Link href={`/courses/${course.slug}`} className="ui-btn ghost">
          {resume ? "Course page" : "Preview"}
        </Link>
      </div>
      {resume?.lastSessionAt && new Date(resume.lastSessionAt).getTime() > 0 ? (
        <p className="cd-foot">Last opened {relativeTime(resume.lastSessionAt)}</p>
      ) : null}
    </article>
  );
}
