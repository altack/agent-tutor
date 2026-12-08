import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import { GroundedArt, PlanArt, SandboxArt, TeachArt, VersionArt } from "@/components/marketing/art";

export const metadata: Metadata = {
  title: "How it works",
  description: "Where course content comes from, what the tutor can see, and what runs inside a sandbox.",
};

const SECTIONS = [
  {
    id: "content",
    tone: "butter",
    Art: GroundedArt,
    nav: "Where content comes from",
    heading: "Every lesson comes from material somebody brought",
    paras: [
      "A course starts as documentation, a spec, notes, a transcript or a page. It is read and split into sources, a curriculum is planned that genuinely covers them, and each lesson is written from only the sources it was mapped to.",
      "Where those sources do not cover an objective, the lesson is told to leave the gap rather than fill it from the model's own knowledge. Then every lesson is reviewed against its sources before the course is published.",
    ],
  },
  {
    id: "plan",
    tone: "lav",
    Art: PlanArt,
    nav: "How it is planned",
    heading: "Planned first, written second",
    paras: [
      "Planning and writing are separate passes. The plan is the smallest curriculum that reaches your goal; lessons are then written a few at a time, so the last one gets the same care as the first.",
      "Your goal, level and pace steer the shape of the plan. They never become content: only your sources do.",
    ],
  },
  {
    id: "tutor",
    tone: "mint",
    Art: TeachArt,
    nav: "What the tutor sees",
    heading: "A tutor that knows where you are",
    paras: [
      "The tutor reads lessons from a frozen copy of the course as you reach them. It knows which lesson you are on, what you have finished and what you asked before, and it teaches one idea at a time.",
      "When an explanation is not landing, it writes a small interactive piece for that exact misunderstanding. When you use it, that arrives as a distinct kind of event: a widget cannot speak as you, and the tutor knows which is which.",
    ],
  },
  {
    id: "sandbox",
    tone: "rose",
    Art: SandboxArt,
    nav: "What runs behind a wall",
    heading: "Real tests, run behind a wall",
    paras: [
      "Exercise code runs in an isolated sandbox with network access denied and a timeout enforced. It is the real test suite, so the failure you see is the real failure.",
      "The interactive pieces the tutor writes are untrusted too. They run in their own sandbox, and one that breaks shows a failure panel rather than taking the page down.",
    ],
  },
  {
    id: "versions",
    tone: "sky",
    Art: VersionArt,
    nav: "Why versions stay put",
    heading: "Versions do not move under you",
    paras: [
      "Every build produces a new, immutable version. When you start a course, your session pins the version that existed at that moment.",
      "If it is rebuilt while you are partway through, your curriculum does not change shape mid-course. You pick up the new version the next time you start fresh.",
    ],
  },
] as const;

export default async function HowItWorksPage() {
  const user = await getUser();
  return (
    <>
      <header className="hw-head ui-rise">
        <p className="ui-kicker">How it works</p>
        <h1>How a course gets made here</h1>
        <p>
          Most of what makes this different is not visible in the interface, so it is written down here: where the
          words come from, what the tutor can see, and what is kept behind a wall.
        </p>
      </header>

      <nav className="hw-toc" aria-label="On this page">
        {SECTIONS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`} className={`tone-${s.tone}`}>
            <span>{i + 1}</span>
            {s.nav}
          </a>
        ))}
      </nav>

      <div className="hw-list">
        {SECTIONS.map(({ id, tone, Art, heading, paras }, i) => (
          <section key={id} id={id} className={`hw-row tone-${tone}`} aria-labelledby={`hw-h-${id}`}>
            <div className="hw-art">
              <Art />
            </div>
            <div className="hw-copy">
              <span className="hw-n">{String(i + 1).padStart(2, "0")}</span>
              <h2 id={`hw-h-${id}`}>{heading}</h2>
              {paras.map((p) => (
                <p key={p.slice(0, 32)}>{p}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <section className="mk-final tone-lav" aria-labelledby="hw-h-final">
        <h2 id="hw-h-final">See it on something you care about</h2>
        <p>Bring one document and a goal. The course is ready in a few minutes.</p>
        <div className="mk-actions">
          <Link href={user ? "/create" : "/login?mode=signup"} className="ui-btn primary lg">
            Build a course <ArrowRightIcon size={16} weight="bold" />
          </Link>
          <Link href="/courses" className="ui-btn outline lg">
            Explore courses
          </Link>
        </div>
      </section>
    </>
  );
}
