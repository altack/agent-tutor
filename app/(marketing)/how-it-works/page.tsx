import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import {
  BadgeSticker,
  BookSticker,
  BubbleSticker,
  BulbSticker,
  CheckSticker,
  LockSticker,
  PencilSticker,
  PinSticker,
  PixelSky,
  SparkSticker,
  STICKER,
  StarSticker,
} from "@/components/marketing/stickers";
import { StickerField, type FieldSticker } from "@/components/marketing/sticker-field";

export const metadata: Metadata = {
  title: "How it works",
  description: "Where lessons come from, what the tutor sees, and how your code gets tested.",
};

/** Each section's sticker scene, in percent of its tile. */
const SCENES: Record<string, FieldSticker[]> = {
  content: [
    { id: "book", x: 24, y: 18, size: 190, rotate: -6, node: <BookSticker /> },
    { id: "check", x: 62, y: 54, size: 92, rotate: 10, node: <CheckSticker /> },
    { id: "spark", x: 16, y: 10, size: 40, rotate: 8, node: <SparkSticker /> },
  ],
  plan: [
    { id: "badge", x: 20, y: 14, size: 170, rotate: -8, node: <BadgeSticker lines={["plan", "first"]} /> },
    { id: "pencil", x: 52, y: 44, size: 170, rotate: 6, node: <PencilSticker /> },
    { id: "spark", x: 76, y: 14, size: 36, rotate: -6, node: <SparkSticker color={STICKER.pink} /> },
  ],
  tutor: [
    { id: "bubble", x: 16, y: 16, size: 180, rotate: -6, node: <BubbleSticker word="hi!" /> },
    { id: "bulb", x: 58, y: 34, size: 150, rotate: 10, node: <BulbSticker /> },
    { id: "spark", x: 50, y: 12, size: 36, rotate: 12, node: <SparkSticker color={STICKER.lav} /> },
  ],
  sandbox: [
    { id: "lock", x: 30, y: 14, size: 180, rotate: 6, node: <LockSticker /> },
    { id: "check", x: 14, y: 56, size: 86, rotate: -10, node: <CheckSticker /> },
    { id: "spark", x: 72, y: 20, size: 40, rotate: 0, node: <SparkSticker color={STICKER.yellow} /> },
  ],
  versions: [
    { id: "pin", x: 30, y: 8, size: 186, rotate: -4, node: <PinSticker /> },
    { id: "star", x: 64, y: 50, size: 110, rotate: 12, node: <StarSticker /> },
    { id: "spark", x: 16, y: 52, size: 36, rotate: -8, node: <SparkSticker /> },
  ],
};

const SECTIONS = [
  {
    id: "content",
    nav: "Where lessons come from",
    heading: "Every lesson starts with your sources",
    paras: [
      "You bring docs, notes, a spec or a web page. Each lesson is written only from the sources it maps to, and leaves a gap where they're silent.",
      "Then a second AI hunts for claims your sources don't back up. Each one gets fixed, or proven with a quote.",
    ],
  },
  {
    id: "plan",
    nav: "How it's planned",
    heading: "Planned first, written second",
    paras: [
      "First a plan: the shortest path to your goal. Then the lessons, a few at a time, so the last gets the same care as the first.",
      "Your goal, level and pace shape the plan. Only your sources become content, and a few ideas that are easier to see get a diagram you can click through.",
    ],
  },
  {
    id: "tutor",
    nav: "What the tutor sees",
    heading: "A tutor that knows where you are",
    paras: [
      "The tutor knows which lesson you're on, what you've finished and what you asked before. It teaches one idea at a time.",
      "Stuck? It builds a small widget for exactly that idea. Your clicks reach the tutor as clicks, so a widget can never speak for you.",
    ],
  },
  {
    id: "sandbox",
    nav: "How your code is tested",
    heading: "Real tests in a locked box",
    paras: [
      "Your code runs in a sandbox with no internet and a time limit. It's the real test suite, so the failure you see is real.",
      "Widgets the tutor builds run in their own sandbox too. If one breaks, you get an error panel, not a broken page.",
    ],
  },
  {
    id: "versions",
    nav: "When a course changes",
    heading: "No surprises mid-lesson",
    paras: [
      "Every build makes a new version that never changes. While you're studying, nothing moves under you.",
      "If the course is updated, you move to the new version the next time you open it, with your progress and a short note on what changed. A lesson that is new, or teaches something you haven't covered, isn't marked done.",
    ],
  },
] as const;

export default async function HowItWorksPage() {
  const user = await getUser();
  return (
    <>
      <header className="hw-head">
        <p className="ui-kicker">How it works</p>
        <h1>
          How a course gets <em>made</em>
        </h1>
        <p>Most of the work happens out of sight. Here it is, step by step.</p>
      </header>

      <nav className="hw-toc" aria-label="On this page">
        {SECTIONS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`}>
            <span>{i + 1}</span>
            {s.nav}
          </a>
        ))}
      </nav>

      <div className="hw-list">
        {SECTIONS.map(({ id, heading, paras }, i) => (
          <section key={id} id={id} className="hw-row" aria-labelledby={`hw-h-${id}`}>
            <div className="hw-art">
              <PixelSky cols={24} rows={14} seed={20 + i} threshold={0.5} />
              <StickerField items={SCENES[id]!} className="hw-field" />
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

      <section className="mk-final" aria-labelledby="hw-h-final">
        <PixelSky cols={48} rows={18} seed={9} clear={{ x: 24, y: 9, rx: 16, ry: 7, keep: 0.34 }} threshold={0.46} />
        <StickerField
          className="mk-final-field"
          items={[
            { id: "badge", x: 4, y: 12, size: 130, rotate: -10, node: <BadgeSticker /> },
            { id: "star", x: 86, y: 54, size: 96, rotate: 12, spare: true, node: <StarSticker /> },
            { id: "spark", x: 84, y: 14, size: 40, rotate: 6, node: <SparkSticker color={STICKER.pink} /> },
          ]}
        />
        <div className="mk-final-copy">
          <h2 id="hw-h-final">
            Try it on <em>your</em> question
          </h2>
          <p>Bring one document and a goal. That&apos;s enough.</p>
          <div className="mk-actions">
            <Link href={user ? "/create" : "/login?mode=signup"} className="ui-btn primary lg mk-go">
              Start your course <ArrowRightIcon size={16} weight="bold" />
            </Link>
            <Link href="/courses" className="mk-text-link">
              or explore courses
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
