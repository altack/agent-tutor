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
  title: { absolute: "AgentTutor: courses built from your own material" },
  description:
    "Describe what you want to learn and hand over the material you trust. You get a course written only from it, and a tutor that teaches it one idea at a time.",
};

const STEPS = [
  {
    tone: "peach",
    Art: BringArt,
    title: "Bring the material",
    body: "Paste notes, link a page or upload files: the docs, the spec, the runbook nobody reads. That is all the course will know.",
  },
  {
    tone: "lav",
    Art: PlanArt,
    title: "It plans and writes",
    body: "The smallest curriculum that covers your goal, then each lesson written from only the sources mapped to it, and reviewed against them.",
  },
  {
    tone: "mint",
    Art: TeachArt,
    title: "A tutor teaches it",
    body: "One idea at a time, at your pace. When something does not land, it builds a small interactive piece for exactly that.",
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
            <SparkleIcon size={13} weight="fill" /> Courses from your own material
          </span>
          <h1>
            Your material.
            <br />A course that{" "}
            <span className="mk-hl">
              teaches
              <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                <path d="M4 14 C 40 6, 80 6, 112 11 S 170 16, 196 7" />
              </svg>
            </span>{" "}
            it.
          </h1>
          <p className="mk-lede">
            Describe what you want to learn and hand over what you trust. You get a course written only from
            it, and a tutor that teaches it one idea at a time.
          </p>
          <div className="mk-actions">
            <Link href={start} className="ui-btn primary lg">
              Build your first course <ArrowRightIcon size={16} weight="bold" />
            </Link>
            <Link href="/courses" className="ui-btn outline lg">
              <CompassIcon size={17} /> Explore courses
            </Link>
          </div>
          <ul className="mk-proof">
            {["Free to start", "Nothing invented", "Real tests, real sandbox"].map((t) => (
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
          <h2 id="mk-h-how">Three steps, then you are learning</h2>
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
          <p className="ui-kicker">Why it holds up</p>
          <h2 id="mk-h-why">Built so you can trust what it teaches</h2>
        </header>
        <div className="mk-bento">
          <article className="mk-feat wide tone-butter">
            <GroundedArt />
            <div>
              <h3>Nothing invented</h3>
              <p>
                Every lesson traces back to the material it was written from. Where your sources are silent, the
                course says so instead of filling the gap.
              </p>
            </div>
          </article>
          <article className="mk-feat tone-sky">
            <WidgetArt />
            <div>
              <h3>Built for what you missed</h3>
              <p>
                When an explanation is not landing, the tutor writes a small widget for that exact misunderstanding
                and watches how you use it.
              </p>
            </div>
          </article>
          <article className="mk-feat tone-rose">
            <SandboxArt />
            <div>
              <h3>Real tests, behind a wall</h3>
              <p>
                Exercises run your code against the actual test suite in an isolated sandbox with no network. You get
                the real failure back.
              </p>
            </div>
          </article>
          <article className="mk-feat wide tone-lav">
            <VersionArt />
            <div>
              <h3>Versions do not move under you</h3>
              <p>
                Every build is frozen. Your session stays on the version it started with, even when the course is
                rebuilt halfway through.
              </p>
            </div>
          </article>
        </div>
      </section>

      {published.length > 0 ? (
        <section className="mk-sec" aria-labelledby="mk-h-courses">
          <div className="mk-sec-row">
            <header className="mk-sec-head">
              <p className="ui-kicker">In the catalogue</p>
              <h2 id="mk-h-courses">Built this way already</h2>
            </header>
            <Link href="/courses" className="ui-btn ghost">
              Explore all <ArrowRightIcon size={14} />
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
        <p>Say it in a sentence. Bring what you have. The course is written while you get a coffee.</p>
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
            Create a free account <ArrowRightIcon size={16} weight="bold" />
          </Link>
        )}
      </section>
    </>
  );
}
