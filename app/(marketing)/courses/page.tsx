import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { browseCourses, topTags } from "@/lib/discovery";
import { getUser } from "@/lib/auth";
import { BrowseFilters } from "@/components/learner/browse-filters";
import {
  CourseTile,
  EmptyDiscovery,
  TileSkeleton,
} from "@/components/learner/course-bits";
import { plural } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Courses",
  description:
    "Every course here was assembled from real source material and is taught by a tutor that adapts to what you do.",
};

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; difficulty?: string; tag?: string; sort?: string }>;
}) {
  const sp = await searchParams;
  const [user, tags] = await Promise.all([getUser(), topTags(10)]);

  const results = await browseCourses({
    q: sp.q,
    difficulty: sp.difficulty,
    tag: sp.tag,
    sort: sp.sort === "short" || sp.sort === "long" ? sp.sort : "new",
    limit: 60,
  });

  const filtered = Boolean(sp.q || sp.difficulty || sp.tag);

  return (
    <div className="page" style={{ paddingBlock: "var(--s7) var(--s9)" }}>
      <header style={{ maxWidth: "40ch", marginBottom: "var(--s6)" }}>
        <h1 className="display-l">Courses</h1>
        <p className="lede" style={{ marginTop: "var(--s3)" }}>
          Each of these was built from source material somebody brought, then
          shaped into a curriculum an agent can teach.
        </p>
      </header>

      <Suspense fallback={<div style={{ height: 88 }} />}>
        <BrowseFilters tags={tags.map((t) => t.tag)} />
      </Suspense>

      <div
        className="row"
        style={{
          marginTop: "var(--s6)",
          marginBottom: "var(--s5)",
          paddingBottom: "var(--s3)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        {/* On an instance with nothing published there is nothing to have
            matched, so the count stays quiet and the empty state below does
            the talking. */}
        <p className="small dim" aria-live="polite">
          {results.length > 0
            ? `${plural(results.length, "course")}${filtered ? " matching" : ""}`
            : filtered
              ? "No matches"
              : ""}
        </p>
        <span className="spacer" />
        {user && (
          <Link href="/studio/new" className="btn btn-sm">
            <PlusIcon size={14} weight="bold" />
            Create a course
          </Link>
        )}
      </div>

      {results.length === 0 ? (
        filtered ? (
          <EmptyDiscovery
            heading="Nothing matches that yet"
            body="Try a broader word, clear the filters, or describe the goal and have a course built for it."
            action={
              <Link href={user ? "/dashboard" : "/login"} className="btn btn-primary">
                Describe what you want to learn
              </Link>
            }
          />
        ) : (
          <EmptyDiscovery
            heading="Nothing published yet"
            body="No courses have been published on this instance. Build the first one from material you already have."
            action={
              <Link href={user ? "/studio/new" : "/login?mode=signup"} className="btn btn-primary">
                <PlusIcon size={16} weight="bold" />
                Create a course
              </Link>
            }
          />
        )
      ) : (
        <Suspense fallback={<TileSkeleton count={8} />}>
          <div className="tile-grid">
            {results.map((c, i) => (
              <div key={c.id} className="rise" style={{ ["--i" as string]: Math.min(i, 8) }}>
                <CourseTile course={c} />
              </div>
            ))}
          </div>
        </Suspense>
      )}
    </div>
  );
}
