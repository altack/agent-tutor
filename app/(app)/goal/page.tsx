import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ArrowRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth";
import { browseCourses } from "@/lib/discovery";
import { CourseTile } from "@/components/learner/course-bits";
import { GoalComposer, ClearGoal } from "@/components/learner/goal-composer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your goal" };

/**
 * Between the ask and a build.
 *
 * Matching first is the honest order: building a course takes minutes and adds
 * another entry to the catalogue, so if something already covers the goal the
 * learner should see it before they commit to that.
 */
export default async function GoalPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireUser();
  const { q } = await searchParams;
  const goal = (q ?? "").trim();
  if (goal.length < 4) redirect("/dashboard");

  // Coarse keyword match. The goal is a sentence and the index is not built for
  // sentences, so the most distinctive words are used rather than the phrase.
  const terms = keywords(goal);
  const found = await Promise.all(terms.slice(0, 3).map((t) => browseCourses({ q: t, limit: 6 })));

  const seen = new Set<string>();
  const matches = found
    .flat()
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .slice(0, 6);

  return (
    <div className="page page-narrow" style={{ paddingBlock: "var(--s7) var(--s9)" }}>
      <div className="stack-4" style={{ marginBottom: "var(--s7)" }}>
        <div className="row">
          <Link href="/dashboard" className="small strong dim">
            Home
          </Link>
          <ClearGoal />
        </div>
        <h1 className="display-m" style={{ maxWidth: "22ch" }}>
          {goal}
        </h1>
        <p className="lede">
          {matches.length > 0
            ? "Some of what already exists looks close. Start one of these, or have a course built for exactly this goal."
            : "Nothing in the catalogue covers this yet. Here is what a course for it would need."}
        </p>
      </div>

      {matches.length > 0 && (
        <section style={{ marginBottom: "var(--s9)" }}>
          <div className="section-head">
            <h2 className="title-l">Already built</h2>
            <Link href={`/courses?q=${encodeURIComponent(terms[0] ?? goal)}`} className="link-more">
              <MagnifyingGlassIcon size={14} />
              Search the catalogue
            </Link>
          </div>
          <div className="tile-grid">
            {matches.map((c) => (
              <CourseTile key={c.id} course={c} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2 className="title-l">
            {matches.length > 0 ? "Or build one for this exactly" : "Build one for this"}
          </h2>
        </div>
        <GoalComposer goal={goal} />
      </section>

      <p className="small faint" style={{ marginTop: "var(--s7)" }}>
        Prefer to drive it yourself? <Link href="/studio/new" style={{ color: "var(--accent)" }}>Open Studio</Link>{" "}
        for full control over the curriculum before anything is written.
        <ArrowRightIcon size={13} style={{ display: "inline", verticalAlign: "-2px", marginLeft: 4 }} />
      </p>
    </div>
  );
}

/** Stopwords out, longest words first: a crude but predictable way to turn a
 *  sentence into something the LIKE-based search can actually match. */
const STOP = new Set(
  ("a an the and or but for to of in on with from about into i me my we you your it its" +
    " want wants wanted need needs learn learning teach teaches teaching help me how what" +
    " enough before after so that this these those be am is are was were do does did" +
    " can could would should will just really very much more most some any").split(/\s+/),
);

function keywords(goal: string): string[] {
  return Array.from(
    new Set(
      goal
        .toLowerCase()
        .replace(/[^a-z0-9\s+#.-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 5);
}
