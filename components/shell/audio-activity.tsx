"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { getAudioActivity } from "@/app/actions/audio";
import { AUDIO_CHANGED, minutesLeft } from "@/lib/course/audio-jobs";
import type { AudioActivity } from "@/lib/course/audio-status";

const POLL_MS = 4_000;
/** How long "Audio saved" stays after the last job ends. */
const DONE_MS = 8_000;

/**
 * Audio being recorded, wherever you are in the app: which course, which
 * chapter, how far. It polls only while something is queued or running, wakes
 * when a page queues more, and says so once when the last one finishes.
 */
export function AudioActivityCard({ initial }: { initial: AudioActivity[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [done, setDone] = useState<{ slug: string; name: string } | null>(null);
  const last = useRef(initial);

  // A server refresh (a build that just queued its chapters, say) brings a
  // fresh list; take it.
  useEffect(() => {
    last.current = initial;
    setItems(initial);
  }, [initial]);

  const live = items.length > 0;
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const look = async () => {
      if (timer) clearTimeout(timer);
      timer = null;
      try {
        const next = await getAudioActivity();
        if (stopped) return;
        const before = last.current;
        last.current = next;
        setItems(next);
        if (before.length > 0 && next.length === 0) {
          setDone({ slug: before[0]!.courseSlug, name: before[0]!.courseName });
          // Updates gets the finished job, and open pages their new version.
          router.refresh();
        }
        if (next.length > 0) setDone(null);
      } catch {
        /* transient; the next look tries again */
      }
      if (!stopped && last.current.length > 0) timer = setTimeout(look, POLL_MS);
    };

    if (live) timer = setTimeout(look, POLL_MS);
    const wake = () => void look();
    window.addEventListener(AUDIO_CHANGED, wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener(AUDIO_CHANGED, wake);
    };
  }, [live, router]);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), DONE_MS);
    return () => clearTimeout(t);
  }, [done]);

  if (items.length === 0) {
    if (!done) return null;
    return (
      <Link href={`/courses/${done.slug}?tab=audio`} className="side-audio" data-state="done" aria-live="polite">
        <span className="side-audio-top">
          <span className="side-audio-icon" aria-hidden="true">
            <CheckIcon size={14} weight="bold" />
          </span>
          <span className="side-audio-head">
            <b>Audio saved</b>
            <small>{done.name}</small>
          </span>
        </span>
      </Link>
    );
  }

  const first = items[0]!;
  const job = first.running;
  const pct = job ? Math.round(job.fraction * 100) : 0;
  const others = items.length - 1;
  const step = !job
    ? "Waiting for the builder"
    : job.step === "scripts"
      ? "Writing scripts"
      : job.step === "voice"
        ? "Warming up the voice"
        : job.step === "publishing"
          ? "Saving"
          : job.current
            ? `Lesson ${job.current.index} of ${job.current.of}`
            : "Recording";
  const left = job ? minutesLeft(job.secondsLeft) : null;

  return (
    <Link
      href={`/courses/${first.courseSlug}?tab=audio`}
      className="side-audio"
      data-state={job ? "live" : "waiting"}
      aria-label={`${job ? "Recording audio" : "Audio waiting"} for ${first.courseName}: ${job?.label ?? ""} ${step}`}
    >
      <span className="side-audio-top">
        <span className="side-audio-icon" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="side-audio-head">
          <b>{job ? "Recording audio" : "Audio waiting"}</b>
          <small>{first.courseName}</small>
        </span>
      </span>
      {job ? (
        <>
          <span className="side-audio-label">{job.label}</span>
          <span
            className="ui-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            style={{ "--value": `${pct}%` } as React.CSSProperties}
          >
            <span />
          </span>
          <span className="side-audio-meta">
            <span>{step}</span>
            <span>{pct}%</span>
          </span>
        </>
      ) : null}
      {first.waiting > 0 || left || others > 0 ? (
        <small className="side-audio-more">
          {[
            left,
            first.waiting > 0 ? `${first.waiting} more waiting` : null,
            others > 0 ? `${others} other course${others === 1 ? "" : "s"}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      ) : null}
    </Link>
  );
}
