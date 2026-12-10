import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import { GroundedArt, PlanArt, SandboxArt, TeachArt, VersionArt } from "@/components/marketing/art";

export const metadata: Metadata = {
  title: "How it works",
  description: "Where lessons come from, what the tutor sees, and how your code gets tested.",
};

const SECTIONS = [
  {
    id: "content",
    tone: "butter",
    Art: GroundedArt,
    nav: "Where lessons come from",
    heading: "Every lesson starts with your sources",
    paras: [
      "You bring docs, notes, a spec or a web page. Each lesson is written only from the sources it maps to, and leaves a gap where they're silent.",
      "Then a second AI hunts for claims your sources don't back up. Each one gets fixed, or proven with a quote.",
    ],
  },
  {
    id: "plan",
    tone: "lav",
    Art: PlanArt,
    nav: "How it's planned",
    heading: "Planned first, written second",
    paras: [
      "First a plan: the shortest path to your goal. Then the lessons, a few at a time, so the last gets the same care as the first.",
      "Your goal, level and pace shape the plan. Only your sources become content, and a few ideas that are easier to see get a diagram you can click through.",
    ],
  },
  {
    id: "tutor",
    tone: "mint",
    Art: TeachArt,
    nav: "What the tutor sees",
    heading: "A tutor that knows where you are",
    paras: [
      "The tutor knows which lesson you're on, what you've finished and what you asked before. It teaches one idea at a time.",
      "Stuck? It builds a small widget for exactly that idea. Your clicks reach the tutor as clicks, so a widget can never speak for you.",
    ],
  },
  {
    id: "sandbox",
    tone: "rose",
    Art: SandboxArt,
    nav: "How your code is tested",
    heading: "Real tests in a locked box",
    paras: [
      "Your code runs in a sandbox with no internet and a time limit. It's the real test suite, so the failure you see is real.",
      "Widgets the tutor builds run in their own sandbox too. If one breaks, you get an error panel, not a broken page.",
    ],
  },
  {
    id: "versions",
    tone: "sky",
    Art: VersionArt,
    nav: "Why versions stay put",
    heading: "No surprises mid-course",
    paras: [
      "Every build makes a new version that never changes. Your session sticks to the version you started.",
      "If the course is rebuilt while you're halfway through, your lessons stay put. You get the new version next time you start fresh.",
    ],
  },
] as const;

export default async function HowItWorksPage() {
  const user = await getUser();
  return (
    <>
      <header className="hw-head ui-rise">
        <p className="ui-kicker">How it works</p>
        <h1>How a course gets made</h1>
        <p>Most of the work happens out of sight. Here it is, step by step.</p>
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
        <h2 id="hw-h-final">Try it on your own docs</h2>
        <p>Bring one document and a goal. That&apos;s enough.</p>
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
