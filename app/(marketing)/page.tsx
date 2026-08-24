import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { browseCourses } from "@/lib/discovery";
import { getUser } from "@/lib/auth";
import { Cover } from "@/components/ui/cover";
import { CourseTile, subjectOf } from "@/components/learner/course-bits";
import { plural } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AgentTutor",
  description:
    "Bring your material and get a course that teaches it, one concept at a time, from a tutor that adapts to what you do.",
};

const HOW: { verb: string; body: string }[] = [
  {
    verb: "Bring the material",
    body: "Documentation, a spec, meeting notes, a transcript, a page you trust. Paste it, link it, or upload it.",
  },
  {
    verb: "Studio reads it and plans",
    body: "It takes an inventory of what you gave it, works out the smallest curriculum that covers the material, then writes each lesson from only the sources that lesson maps to.",
  },
  {
    verb: "The tutor teaches from that",
    body: "One concept at a time, code before theory, and when an explanation is not landing it builds a small interactive piece for the exact thing you misread.",
  },
];

export default async function LandingPage() {
  const [user, published] = await Promise.all([getUser(), browseCourses({ limit: 6 })]);
  const lead = published[0];

  return (
    <>
      <section className="page landing-hero">
        <div className="stack-5">
          <h1>
            {/* Two sentences, so they get a line each above the fold. Below
                760px the spans go back to wrapping naturally. */}
            <span>Your material.</span> <span>A course that teaches it.</span>
          </h1>
          <p className="lede">
            Describe a goal or hand over your docs. Lessons are written from your
            sources, then taught one at a time.
          </p>
          <div className="cluster">
            <Link
              href={user ? "/dashboard" : "/login?mode=signup"}
              className="btn btn-primary btn-lg"
            >
              Start learning
              <ArrowRightIcon size={17} weight="bold" />
            </Link>
            <Link href="/studio" className="btn btn-lg">
              Open Studio
            </Link>
          </div>
        </div>

        {/* Not a mock. This is the product's own cover art, prose styles and
            tutor turn, rendered from a real published course when one exists. */}
        <div className="hero-artefact" aria-label="A lesson as it appears in the course player">
          <Cover
            seed={lead?.slug ?? "row-level-security"}
            subject={lead ? subjectOf(lead) : "postgres database security"}
            shape="banner"
          />
          <div className="hero-artefact-body">
            <p className="micro faint">
              {lead
                ? `${lead.name} · Lesson 3`
                : "Postgres row-level security · Lesson 3"}
            </p>
            <h2 className="title-l">What a policy actually enforces</h2>
            <div className="prose" style={{ fontSize: "1rem" }}>
              <p>
                A policy is not a filter the application chooses to apply. It is a
                predicate the planner folds into every query against the table,
                which is why bypassing it requires a role, not a flag.
              </p>
            </div>
          </div>
          <div className="hero-artefact-tutor">
            <p className="turn-who">Tutor</p>
            <p className="small dim">
              You skipped past the <code>USING</code> clause twice. Here is the
              same table with two roles side by side, so you can watch which rows
              disappear.
            </p>
          </div>
        </div>
      </section>

      {/* Layout family 2: sticky heading against a numbered hairline list. */}
      <section className="page section">
        <div className="collection" style={{ gap: "var(--s8)" }}>
          <div style={{ position: "sticky", top: "calc(var(--nav-h) + var(--s6))" }}>
            <h2 className="display-l" style={{ maxWidth: "12ch" }}>
              Nothing is invented
            </h2>
            <p className="lede" style={{ marginTop: "var(--s4)" }}>
              A lesson whose sources do not cover an objective is told to leave
              the gap rather than fill it from the model&apos;s own knowledge.
            </p>
          </div>

          <ol className="listing" style={{ listStyle: "none" }}>
            {HOW.map((h, i) => (
              <li className="listing-row" key={h.verb} style={{ alignItems: "start" }}>
                <span className="listing-index">{String(i + 1).padStart(2, "0")}</span>
                <span>
                  <span className="listing-title">{h.verb}</span>
                  <span className="small dim" style={{ display: "block", marginTop: 6 }}>
                    {h.body}
                  </span>
                </span>
                <span />
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Layout family 3: a rail of real courses. */}
      {published.length > 0 && (
        <section className="page section-tight">
          <div className="section-head">
            <h2 className="display-m">Built this way already</h2>
            <Link href="/courses" className="link-more">
              Browse all
              <ArrowRightIcon size={14} weight="bold" />
            </Link>
          </div>
          <div className="rail-scroll">
            {published.map((c) => (
              <CourseTile key={c.id} course={c} />
            ))}
          </div>
        </section>
      )}

      {/* Layout family 4: a full-width statement band, no cards. */}
      <section className="page section">
        <div
          style={{
            borderTop: "1px solid var(--ink)",
            borderBottom: "1px solid var(--line)",
            paddingBlock: "var(--s7)",
          }}
        >
          <p className="display-m" style={{ maxWidth: "24ch", marginBottom: "var(--s6)" }}>
            Exercises run in a hardware-isolated microVM with no network access.
          </p>
          <div
            style={{
              display: "grid",
              gap: "var(--s6)",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            }}
          >
            <p className="small dim">
              Not a syntax check. The actual test suite runs against the code you
              wrote, and you get the actual failure back.
            </p>
            <p className="small dim">
              One warm sandbox per session rather than one per submission, because
              the boundary that has to hold is between learners, not between your
              own attempts.
            </p>
            <p className="small dim">
              Interactive pieces the tutor writes are untrusted too. They run
              behind the same wall, and one that breaks shows you a failure panel
              instead of an empty page.
            </p>
          </div>
        </div>
      </section>

      {/* Layout family 5: split, reversed against the hero. */}
      <section className="page section-tight">
        <div className="landing-hero" style={{ minHeight: 0, paddingBlock: 0 }}>
          <div style={{ order: 2 }} className="stack-4">
            <h2 className="display-m" style={{ maxWidth: "16ch" }}>
              Studio turns what you already wrote into something teachable
            </h2>
            <p className="lede">
              Point it at the runbook nobody reads, the spec that keeps getting
              re-explained, or the docs your team wrote last quarter.
            </p>
            <div className="cluster">
              <Link href="/studio" className="btn btn-primary">
                Open Studio
                <ArrowRightIcon size={16} weight="bold" />
              </Link>
              <Link href="/how-it-works" className="btn">
                How it works
              </Link>
            </div>
          </div>
          <div style={{ order: 1 }}>
            <Cover seed="studio-workspace" subject="design craft workshop" shape="wide" />
          </div>
        </div>
      </section>

      {published.length > 0 && (
        <p className="page small faint" style={{ paddingBottom: "var(--s7)" }}>
          {plural(published.length, "course")} published on this instance.
        </p>
      )}
    </>
  );
}
