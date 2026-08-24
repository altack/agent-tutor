"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  ClockCounterClockwiseIcon,
  InfoIcon,
  MicrophoneIcon,
  SparkleIcon,
  StopCircleIcon,
} from "@phosphor-icons/react/dist/ssr";

/**
 * The ask.
 *
 * This is a composer, not a chat input. The question is a real label in display
 * type, the field is generous enough to hold a sentence you actually meant, and
 * the examples are specific goals rather than topics, because "Italian" and
 * "conversational Italian before a trip in March" produce very different
 * courses.
 *
 * Submitting does not start a build. It goes to /goal, where the goal is
 * matched against what already exists before anything is generated.
 */

const EXAMPLES: { text: string; kind: string }[] = [
  {
    text: "Teach me enough Python to automate my weekly reports",
    kind: "Project",
  },
  {
    text: "I want to hold a conversation in Italian before my trip in March",
    kind: "Deadline",
  },
  {
    text: "Explain how database indexes actually work, from first principles",
    kind: "Concept",
  },
  {
    text: "Help me understand our team's Postgres row-level security setup",
    kind: "Onboarding",
  },
];

const RECENT_KEY = "agent-tutor:recent-goals";
const MAX_LEN = 600;

export function rememberGoal(goal: string) {
  try {
    const prev: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const next = [goal, ...prev.filter((g) => g !== goal)].slice(0, 4);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* private window - the field still works, it just will not remember */
  }
}

export function Ask({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
      if (Array.isArray(parsed)) setRecent(parsed.filter((g): g is string => typeof g === "string"));
    } catch {
      /* defaults are a correct answer */
    }
  }, []);

  // Grow with the text rather than scrolling a three-line box.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [value]);

  const { listening, supported, toggle } = useDictation((chunk) =>
    setValue((v) => (v ? `${v} ${chunk}` : chunk).slice(0, MAX_LEN)),
  );

  const submit = () => {
    const goal = value.trim();
    if (goal.length < 4) return;
    rememberGoal(goal);
    router.push(`/goal?q=${encodeURIComponent(goal)}`);
  };

  const suggestions = recent.length
    ? recent.map((text) => ({ text, kind: "Recent", recent: true }))
    : EXAMPLES.map((e) => ({ ...e, recent: false }));

  return (
    <div className="ask">
      <label className="ask-question" htmlFor="ask-goal">
        What do you want to learn?
      </label>

      <div className="ask-box">
        <textarea
          id="ask-goal"
          ref={ta}
          className="ask-input"
          rows={2}
          value={value}
          autoFocus={autoFocus}
          maxLength={MAX_LEN}
          placeholder="Describe it the way you would to a good teacher. What you want to be able to do, what you already know, and when you need it by."
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />

        <div className="ask-foot">
          {supported && (
            <button
              type="button"
              className="btn btn-quiet btn-icon btn-sm"
              onClick={toggle}
              aria-pressed={listening}
              aria-label={listening ? "Stop dictation" : "Dictate your goal"}
              title={listening ? "Stop dictation" : "Dictate your goal"}
            >
              {listening ? (
                <StopCircleIcon size={18} weight="fill" style={{ color: "var(--danger)" }} />
              ) : (
                <MicrophoneIcon size={18} />
              )}
            </button>
          )}

          <span className="ask-count" aria-live="polite">
            {listening ? "Listening" : value.length > MAX_LEN - 80 ? `${MAX_LEN - value.length} left` : ""}
          </span>

          <span className="spacer" />

          <span className="micro faint masthead-desktop-only">
            <kbd>Ctrl</kbd> <kbd>Enter</kbd>
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={submit}
            disabled={value.trim().length < 4}
          >
            Find or build it
            <ArrowRightIcon size={16} weight="bold" />
          </button>
        </div>

        <div className="ask-examples">
          {suggestions.slice(0, 4).map((s) => (
            <button
              key={s.text}
              type="button"
              className="ask-example"
              onClick={() => {
                setValue(s.text);
                ta.current?.focus();
              }}
            >
              {s.recent ? <ClockCounterClockwiseIcon size={15} /> : <SparkleIcon size={15} />}
              <span className="truncate">{s.text}</span>
              <span className="ask-example-kind">{s.kind}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="ask-explainer">
        <InfoIcon size={15} />
        <span>
          We look for a course that already covers it first. If nothing fits, you
          can have one built from material you bring, and we will tell you when
          it is ready.
        </span>
      </p>
    </div>
  );
}

/**
 * Dictation, feature-detected rather than assumed.
 *
 * The Web Speech API is Chromium-only in practice and sends audio to a vendor
 * service, so the control is simply absent where it does not exist rather than
 * shown and broken.
 */
/** Only the surface actually used, declared locally so this does not depend on
 *  whether the installed TypeScript ships Web Speech in lib.dom. */
interface Recogniser {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

function useDictation(onText: (chunk: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recogniser | null>(null);
  const cbRef = useRef(onText);
  cbRef.current = onText;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as unknown as Record<string, undefined | (new () => Recogniser)>;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;

    setSupported(true);
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      const text = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (text) cbRef.current(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;

    return () => {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
      recRef.current = null;
    };
  }, []);

  const toggle = () => {
    const rec = recRef.current;
    if (!rec) return;
    if (listening) {
      rec.stop();
      setListening(false);
      return;
    }
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  return { supported, listening, toggle };
}
