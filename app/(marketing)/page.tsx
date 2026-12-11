import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import {
  BadgeSticker,
  BookSticker,
  BubbleSticker,
  BulbSticker,
  CapSticker,
  CheckSticker,
  HeadphonesSticker,
  MagnifierSticker,
  PencilSticker,
  PixelSky,
  QuestionSticker,
  SparkSticker,
  StarSticker,
  STICKER,
  SunSticker,
} from "@/components/marketing/stickers";
import { StickerField, type FieldSticker } from "@/components/marketing/sticker-field";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "AgentTutor: your curiosity, your course" },
  description:
    "Bring a question and the sources you trust. Get a course written only from them, with a tutor beside every lesson.",
};

const HERO: FieldSticker[] = [
  { id: "magnifier", x: 2, y: 2, size: 150, rotate: -12, node: <MagnifierSticker /> },
  { id: "badge", x: 50, y: -3, size: 178, rotate: 9, node: <BadgeSticker /> },
  { id: "spark-a", x: 36, y: 22, size: 44, rotate: 10, spare: true, node: <SparkSticker /> },
  { id: "bulb", x: 75, y: 29, size: 150, rotate: 11, node: <BulbSticker /> },
  { id: "star", x: -2, y: 38, size: 132, rotate: -10, node: <StarSticker /> },
  { id: "question", x: 35, y: 31, size: 168, rotate: 7, node: <QuestionSticker /> },
  { id: "spark-b", x: 93, y: 13, size: 38, rotate: -8, spare: true, node: <SparkSticker color={STICKER.pink} /> },
  { id: "cap", x: 66, y: 60, size: 164, rotate: -9, node: <CapSticker /> },
  { id: "bubble", x: 1, y: 68, size: 170, rotate: -6, node: <BubbleSticker /> },
  { id: "pencil", x: 38, y: 74, size: 160, rotate: 4, spare: true, node: <PencilSticker /> },
  { id: "spark-c", x: 29, y: 63, size: 40, rotate: 14, spare: true, node: <SparkSticker color={STICKER.lav} /> },
];

const FINAL: FieldSticker[] = [
  { id: "sun", x: 3, y: 10, size: 112, rotate: -10, node: <SunSticker /> },
  { id: "book", x: 8, y: 58, size: 108, rotate: 8, spare: true, node: <BookSticker /> },
  { id: "bubble", x: 82, y: 6, size: 118, rotate: 8, node: <BubbleSticker word="how?" /> },
  { id: "star", x: 86, y: 60, size: 92, rotate: 12, spare: true, node: <StarSticker /> },
  { id: "spark", x: 20, y: 40, size: 30, rotate: 0, spare: true, node: <SparkSticker color={STICKER.yellow} /> },
];

const STEPS = [
  {
    Sticker: BubbleSticker,
    title: "Ask",
    body: "Say what you want to understand, in a line. Add notes, a link or a few files to learn it from.",
  },
  {
    Sticker: PencilSticker,
    title: "We write it",
    body: "AI plans the lessons and writes each one from your sources only. A second AI checks every lesson against them.",
  },
  {
    Sticker: HeadphonesSticker,
    title: "You learn it",
    body: "Read it, listen to it or page through it as slides. A tutor sits beside every lesson to explain, quiz you and help when you're stuck.",
  },
] as const;

const TRUST = [
  {
    title: "Nothing made up",
    body: "Every lesson comes from your sources, and a second AI checks it against them. Where they're silent, the course says so.",
  },
  {
    title: "Help right where you're stuck",
    body: "When an explanation doesn't land, the tutor builds a small interactive widget for that one idea, then watches how you use it.",
  },
  {
    title: "Real tests for your code",
    body: "Exercises run against actual tests in a locked sandbox with no internet. You get the real error back, not a guess.",
  },
  {
    title: "No surprises mid-course",
    body: "Every build is frozen. You stay on the version you started, even if the course is rebuilt.",
  },
] as const;

/** A small sticker set into a line of text. */
function Inline({ children, tilt = 0 }: { children: React.ReactNode; tilt?: number }) {
  return (
    <span className="mk-inl" style={{ rotate: `${tilt}deg` }} aria-hidden="true">
      {children}
    </span>
  );
}

export default async function LandingPage() {
  const user = await getUser();
  const start = user ? "/create" : "/login?mode=signup";

  return (
    <>
      <section className="mk-hero" aria-labelledby="mk-h-hero">
        <PixelSky cols={64} rows={30} seed={11} clear={{ x: 17, y: 15, rx: 24, ry: 16, keep: 0.5 }} threshold={0.54} />
        <div className="mk-hero-copy">
          <p className="mk-pill">
            <span className="mk-pill-dot" aria-hidden="true" /> New: lessons you can listen to
          </p>
          <h1 id="mk-h-hero">
            Your{" "}
            <span className="mk-hl">
              <em>curiosity</em>
              <svg viewBox="0 0 220 24" preserveAspectRatio="none" aria-hidden="true">
                <path pathLength={1} d="M5 15 C 28 5, 48 21, 74 12 S 118 4, 142 13 S 188 21, 215 9" />
              </svg>
            </span>
            .
            <br />
            Your course.
          </h1>
          <p className="mk-lede">
            Bring a question and the notes, links or PDFs you trust. AgentTutor turns them into a course written only
            from those sources, with a tutor beside every lesson to explain, quiz you and answer as you go.
          </p>
          <div className="mk-actions">
            <Link href={start} className="ui-btn primary lg mk-go">
              Start your course <ArrowRightIcon size={16} weight="bold" />
            </Link>
            <Link href="/courses" className="mk-text-link">
              or explore courses
            </Link>
          </div>
          <p className="mk-note">
            <CheckSticker className="mk-note-icon" />
            Free to sign up. Every lesson is checked against its sources.
          </p>
        </div>
        <StickerField items={HERO} className="mk-hero-field" />
      </section>

      <section className="mk-manifesto" aria-label="Why AgentTutor">
        <p>
          <span className="mk-quiet">
            Most courses answer <em>someone else&apos;s</em>{" "}
            <span className="mk-glue">
              question.
              <Inline tilt={8}>
                <QuestionSticker />
              </Inline>
            </span>
          </span>{" "}
          Here you bring your own, with the notes and docs you{" "}
          <span className="mk-glue">
            trust
            <Inline tilt={-6}>
              <BookSticker />
            </Inline>
          </span>{" "}
          and get a course that answers it, one lesson at a{" "}
          <span className="mk-glue">
            time.
            <Inline tilt={10}>
              <StarSticker />
            </Inline>
          </span>
        </p>
      </section>

      <section className="mk-sec" aria-labelledby="mk-h-how">
        <header className="mk-sec-head">
          <p className="ui-kicker">How it works</p>
          <h2 id="mk-h-how">
            From a <em>question</em> to a course
          </h2>
        </header>
        <ol className="mk-steps">
          {STEPS.map(({ Sticker, title, body }, i) => (
            <li key={title} className="mk-step">
              <Sticker className="mk-step-stk" />
              <span className="mk-step-n">{String(i + 1).padStart(2, "0")}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mk-sec" aria-labelledby="mk-h-trust">
        <header className="mk-sec-head">
          <p className="ui-kicker">Why trust it</p>
          <h2 id="mk-h-trust">
            Checked <em>before</em> you see it
          </h2>
        </header>
        <dl className="mk-trust">
          {TRUST.map(({ title, body }) => (
            <div key={title}>
              <dt>
                <CheckSticker className="mk-trust-icon" />
                {title}
              </dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mk-final" aria-labelledby="mk-h-final">
        <PixelSky cols={48} rows={18} seed={4} clear={{ x: 24, y: 9, rx: 16, ry: 7, keep: 0.34 }} threshold={0.46} />
        <StickerField items={FINAL} className="mk-final-field" />
        <div className="mk-final-copy">
          <h2 id="mk-h-final">
            What are you <em>curious</em> about?
          </h2>
          <p>Say it in one line. Add what you have. Get your course.</p>
          {user ? (
            <form action="/create" className="mk-final-form">
              <label htmlFor="mk-goal" className="sr-only">
                What you want to learn
              </label>
              <input
                id="mk-goal"
                name="goal"
                className="ui-input"
                placeholder="e.g. How database indexes actually work"
                autoComplete="off"
              />
              <button type="submit" className="ui-btn primary lg mk-go">
                Start <ArrowRightIcon size={16} weight="bold" />
              </button>
            </form>
          ) : (
            <Link href="/login?mode=signup" className="ui-btn primary lg mk-go">
              Sign up free <ArrowRightIcon size={16} weight="bold" />
            </Link>
          )}
        </div>
      </section>
    </>
  );
}
