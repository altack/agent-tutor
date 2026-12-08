import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { ArrowRightIcon, PlusIcon, SparkleIcon } from "@phosphor-icons/react/dist/ssr";
import { browseCourses, enrolledIds, topTags } from "@/lib/discovery";
import { getUser } from "@/lib/auth";
import { plural } from "@/lib/format";
import { CourseCardBody, cardClass } from "@/components/course/course-card";
import { CourseArt } from "@/components/ui/course-art";
import { LEVEL, duration } from "@/components/ui/bits";
import { ExploreFrame } from "@/components/explore/explore-frame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore",
  description:
    "Every course here was built from real source material and is taught by a tutor that adapts to what you do.",
};

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; difficulty?: string; tag?: string; sort?: string }>;
}) {
  const sp = await searchParams;
  const user = await getUser();
  const [tags, results, mine] = await Promise.all([
    topTags(14),
    browseCourses({
      q: sp.q,
      difficulty: sp.difficulty,
      tag: sp.tag,
      sort: sp.sort === "short" || sp.sort === "long" ? sp.sort : "new",
      limit: 60,
    }),
    user ? enrolledIds(user.id) : Promise.resolve([] as string[]),
  ]);

  const enrolled = new Set(mine);
  const query = (sp.q ?? "").trim();
  const filtered = Boolean(query || sp.difficulty || sp.tag);
  // A search that names a subject can become a course. The goal is carried to
  // /create, which also shows these same matches while it is being refined.
  const goal = query || sp.tag || "";
  const createHref = user
    ? goal
      ? `/create?goal=${encodeURIComponent(goal)}`
      : "/create"
    : "/login?mode=signup";

  return (
    <div className="pg ex-page">
      <header className="pg-head ui-rise">
        <div>
          <h1 className="pg-title">Explore</h1>
          <p className="pg-sub">Courses built from real material, each taught by a tutor that adapts to you.</p>
        </div>
        <div className="pg-actions">
          <Link href={user ? "/create" : "/login?mode=signup"} className="ui-btn primary">
            <PlusIcon size={16} weight="bold" />
            New course
          </Link>
        </div>
      </header>

      <Suspense fallback={<div className="ex-filters-skeleton ui-skeleton" />}>
        <ExploreFrame tags={tags}>
          <p className="ex-count" aria-live="polite">
            {results.length > 0
              ? `${plural(results.length, "course")}${filtered ? " found" : ""}`
              : filtered
                ? "No matches"
                : ""}
          </p>

          {results.length === 0 ? (
            <section className="ex-empty tone-peach">
              <CourseArt shape="burst" className="ex-empty-art" />
              <div>
                <h2>{filtered ? "Nothing matches that yet" : "Nothing published yet"}</h2>
                <p>
                  {filtered
                    ? "Try a broader word or clear the filters. Or have a course built for exactly this, from material you bring."
                    : "No courses have been published here. Build the first one from material you already have."}
                </p>
                <Link href={createHref} className="ui-btn primary">
                  <SparkleIcon size={15} weight="fill" />
                  {goal ? `Build a course on “${goal.length > 40 ? `${goal.slice(0, 40)}…` : goal}”` : "Build a course"}
                </Link>
              </div>
            </section>
          ) : (
            <div className="ex-grid ui-stagger">
              {results.map((c) => (
                <Link key={c.id} href={`/courses/${c.slug}`} className={cardClass(c, "ex-card")}>
                  <CourseCardBody
                    course={c}
                    desc={c.description}
                    badge={enrolled.has(c.id) ? <span className="ui-badge ex-mine">Enrolled</span> : null}
                    foot={
                      <>
                        <span>{LEVEL[c.difficulty]}</span>
                        <span>
                          {plural(c.totalLessons, "lesson")} · {duration(c.estimatedHours, c.totalLessons)}
                        </span>
                      </>
                    }
                  />
                </Link>
              ))}

              <Link href={createHref} className="ex-build">
                <span className="ex-build-icon">
                  <PlusIcon size={20} weight="bold" />
                </span>
                <span className="ex-build-title">
                  {goal ? "Not quite it?" : "Missing something?"}
                </span>
                <span className="ex-build-body">
                  {goal
                    ? `Build a course on “${goal.length > 32 ? `${goal.slice(0, 32)}…` : goal}” from your own material.`
                    : "Describe it, bring the material, and get a course built for it."}
                </span>
                <span className="ex-build-go">
                  Start <ArrowRightIcon size={14} />
                </span>
              </Link>
            </div>
          )}
        </ExploreFrame>
      </Suspense>
    </div>
  );
}
