import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { Cover } from "@/components/ui/cover";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Where course content comes from, what the tutor can see, and what runs inside a sandbox.",
};

const SECTIONS: { heading: string; paras: string[] }[] = [
  {
    heading: "Where the content comes from",
    paras: [
      "A course starts as source material somebody brought: documentation, a spec, notes, a transcript, a page. Studio takes an inventory of it, plans the smallest curriculum that genuinely covers the material, then writes each lesson from only the sources that lesson was mapped to.",
      "Two passes, not one. Asking for a dozen lesson bodies in a single response blows the output budget and the quality falls off badly toward the end.",
      "Where the mapped sources do not cover an objective, the lesson is told to leave the gap rather than fill it from the model's own knowledge.",
    ],
  },
  {
    heading: "What the tutor can see",
    paras: [
      "The tutor reads lessons from a frozen snapshot of the course, on demand, as you reach them. It knows which lesson you are on, what you have completed, and what you have asked before.",
      "It does not carry the whole curriculum in its head. A learner who covers three lessons pays for three lessons, not for all thirty-five, and the conversation stays cheap enough to be long.",
      "When you interact with something it built for you, that arrives as a distinct kind of event. A widget cannot speak as you, and the tutor is told which is which.",
    ],
  },
  {
    heading: "What runs behind a wall",
    paras: [
      "Exercise code runs in a hardware-isolated microVM with network access denied and a timeout enforced. It is the real test suite, so you get the real failure.",
      "The interactive pieces the tutor writes are untrusted too. They execute in a separate sandbox, and one that breaks shows a failure panel rather than taking the page down.",
      "Course snapshots are immutable. The application can read them and cannot write them, so a tutor that is fully prompt-injected into trying still has no tool that can and no permission to try with.",
    ],
  },
  {
    heading: "Versions do not move under you",
    paras: [
      "Every build produces a new immutable version. When you start a course, your session pins the version that existed at that moment.",
      "If the creator rebuilds it while you are partway through, your curriculum does not change shape mid-course. You pick up the new version the next time you start fresh.",
    ],
  },
];

export default function HowItWorksPage() {
  return (
    <div className="page page-narrow" style={{ paddingBlock: "var(--s8) var(--s9)" }}>
      <header className="stack-4" style={{ marginBottom: "var(--s7)" }}>
        <h1 className="display-l" style={{ maxWidth: "16ch" }}>
          How a course gets made here
        </h1>
        <p className="lede" style={{ fontSize: "1.125rem" }}>
          Most of what makes this different is not visible in the interface, so
          it is written down instead.
        </p>
      </header>

      <div style={{ marginBottom: "var(--s8)" }}>
        <Cover seed="how-it-works-diagram" subject="science research theory" shape="banner" />
      </div>

      <div className="stack-6">
        {SECTIONS.map((s) => (
          <section key={s.heading}>
            <h2 className="title-l" style={{ marginBottom: "var(--s4)" }}>
              {s.heading}
            </h2>
            <div className="prose" style={{ fontSize: "1.0625rem" }}>
              {s.paras.map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="rule" style={{ marginBlock: "var(--s7)" }} />

      <div className="cluster">
        <Link href="/courses" className="btn btn-primary">
          Browse courses
          <ArrowRightIcon size={16} weight="bold" />
        </Link>
        <Link href="/studio" className="btn">
          Open Studio
        </Link>
      </div>
    </div>
  );
}
