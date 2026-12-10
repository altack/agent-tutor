import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon, CheckIcon, CompassIcon, SparkleIcon } from "@phosphor-icons/react/dist/ssr";
import { browseCourses } from "@/lib/discovery";
import { getUser } from "@/lib/auth";
import { plural } from "@/lib/format";
import { CourseCardBody, cardClass } from "@/components/course/course-card";
import { CourseArt } from "@/components/ui/course-art";
import { LEVEL } from "@/components/ui/bits";
import {
  BringArt,
  GroundedArt,
  HeroScene,
  PlanArt,
  SandboxArt,
  TeachArt,
  VersionArt,
  WidgetArt,
} from "@/components/marketing/art";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "AgentTutor: your docs, taught back to you" },
  description:
    "Drop in your docs and get a course written only from them. A live AI tutor sits beside every lesson.",
};

const STEPS = [
  {
    tone: "peach",
    Art: BringArt,
    title: "Bring your docs",
    body: "Paste notes, add a link or upload files. Even the runbook nobody reads.",
  },
  {
    tone: "lav",
    Art: PlanArt,
    title: "AI writes the course",
    body: "It plans the lessons and writes each one from your sources. Then a second AI checks every lesson against them.",
  },
  {
    tone: "mint",
    Art: TeachArt,
    title: "A tutor teaches it",
    body: "One idea at a time, at your pace. Stuck? It builds a small widget just for that.",
  },
] as const;

export default async function LandingPage() {
  const [user, published] = await Promise.all([getUser(), browseCourses({ limit: 4 })]);
  const start = user ? "/create" : "/login?mode=signup";

  return (
    <>
      <section className="mk-hero">
        <div className="mk-hero-copy ui-rise">
          <span className="ui-badge tone-lav lg">
            <SparkleIcon size={13} weight="fill" /> Courses made from your docs
          </span>
          <h1>
            Drop in your docs.
            <br />Get a course that{" "}
            <span className="mk-hl">
              teaches
              <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                <path d="M4 14 C 40 6, 80 6, 112 11 S 170 16, 196 7" />
              </svg>
            </span>{" "}
            them.
          </h1>
          <p className="mk-lede">
            Every lesson is written from your sources and nothing else. A live tutor sits beside it and answers
            as you read.
          </p>
          <div className="mk-actions">
            <Link href={start} className="ui-btn primary lg">
              Build a course <ArrowRightIcon size={16} weight="bold" />
            </Link>
            <Link href="/courses" className="ui-btn outline lg">
              <CompassIcon size={17} /> Explore courses
            </Link>
          </div>
          <ul className="mk-proof">
            {["Free to sign up", "Nothing made up", "Real tests for your code"].map((t) => (
              <li key={t}>
                <CheckIcon size={14} weight="bold" /> {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="mk-hero-art">
          <HeroScene />
        </div>
      </section>

      <section className="mk-sec" aria-labelledby="mk-h-how">
        <header className="mk-sec-head">
          <p className="ui-kicker">How it works</p>
          <h2 id="mk-h-how">Three steps to your first lesson</h2>
        </header>
        <ol className="mk-steps">
          {STEPS.map(({ tone, Art, title, body }, i) => (
            <li key={title} className={`mk-step tone-${tone}`}>
              <div className="mk-step-art">
                <Art />
              </div>
              <span className="mk-step-n">{i + 1}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mk-sec" aria-labelledby="mk-h-why">
        <header className="mk-sec-head">
          <p className="ui-kicker">Why trust it</p>
          <h2 id="mk-h-why">Checked before you ever see it</h2>
        </header>
        <div className="mk-bento">
          <article className="mk-feat wide tone-butter">
            <GroundedArt />
            <div>
              <h3>Nothing made up</h3>
              <p>
                Every lesson comes from your sources, and a second AI checks it against them. Where they&apos;re silent,
                the course says so.
              </p>
            </div>
          </article>
          <article className="mk-feat tone-sky">
            <WidgetArt />
            <div>
              <h3>Help right where you&apos;re stuck</h3>
              <p>
                When an explanation doesn&apos;t land, the tutor builds a small widget for that one idea. Then it watches
                how you use it.
              </p>
            </div>
          </article>
          <article className="mk-feat tone-rose">
            <SandboxArt />
            <div>
              <h3>Real tests, locked box</h3>
              <p>
                Your code runs against the actual tests, in a sandbox with no internet. You get the real error back.
              </p>
            </div>
          </article>
          <article className="mk-feat wide tone-lav">
            <VersionArt />
            <div>
              <h3>No surprises mid-course</h3>
              <p>
                Every build is frozen. You stay on the version you started, even if the course is rebuilt.
              </p>
            </div>
          </article>
        </div>
      </section>

      {published.length > 0 ? (
        <section className="mk-sec" aria-labelledby="mk-h-courses">
          <div className="mk-sec-row">
            <header className="mk-sec-head">
              <p className="ui-kicker">Explore</p>
              <h2 id="mk-h-courses">Try one now</h2>
            </header>
            <Link href="/courses" className="ui-btn ghost">
              See all <ArrowRightIcon size={14} />
            </Link>
          </div>
          <div className="mk-courses ui-stagger">
            {published.map((c) => (
              <Link key={c.id} href={`/courses/${c.slug}`} className={cardClass(c, "ex-card")}>
                <CourseCardBody
                  course={c}
                  desc={c.description}
                  foot={
                    <>
                      <span>{LEVEL[c.difficulty]}</span>
                      <span>{plural(c.totalLessons, "lesson")}</span>
                    </>
                  }
                />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="mk-final tone-peach" aria-labelledby="mk-h-final">
        <CourseArt shape="clover" className="mk-final-art a" />
        <CourseArt shape="burst" className="mk-final-art b" />
        <CourseArt shape="petals" className="mk-final-art c" />
        <h2 id="mk-h-final">What do you want to learn?</h2>
        <p>Say it in one line. Add what you have. Get a course.</p>
        {user ? (
          <form action="/create" className="mk-final-form">
            <label htmlFor="mk-goal" className="sr-only">
              Your goal
            </label>
            <input
              id="mk-goal"
              name="goal"
              className="ui-input"
              placeholder="e.g. How database indexes actually work"
              autoComplete="off"
            />
            <button type="submit" className="ui-btn primary lg">
              Start <ArrowRightIcon size={16} weight="bold" />
            </button>
          </form>
        ) : (
          <Link href="/login?mode=signup" className="ui-btn primary lg">
            Sign up free <ArrowRightIcon size={16} weight="bold" />
          </Link>
        )}
      </section>
    </>
  );
}
