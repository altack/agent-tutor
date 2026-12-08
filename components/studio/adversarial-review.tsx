import Link from "next/link";
import {
  CheckCircleIcon,
  DownloadSimpleIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { CourseReview } from "@/lib/db/schema";
import type { LoadedReview } from "@/lib/course/review-store";
import { reviewView, type EvidenceView, type FindingView, type LessonView } from "@/lib/course/review-view";

/**
 * The adversarial review, for the people who made the course.
 *
 * Everything here is read from the review's event trail, and the trail's hash
 * chain is verified on every render: the badge at the top says whether this
 * is the record as it was written. Learners never see any of it, and the tutor
 * never reads it.
 */

const STATUS: Record<CourseReview["status"], { label: string; tone: string }> = {
  running: { label: "Running", tone: "info" },
  passed: { label: "Passed", tone: "ok" },
  needs_attention: { label: "Needs attention", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
};

const STATE: Record<FindingView["state"], { label: string; tone: string }> = {
  fixed: { label: "Fixed", tone: "ok" },
  upheld: { label: "Kept: author proved it", tone: "info" },
  unresolved: { label: "Unresolved", tone: "bad" },
  open: { label: "Open", tone: "warn" },
};

const ACTOR: Record<string, string> = { reviewer: "Reviewer", author: "Author", host: "Host" };

const when = (d: Date | string | null) =>
  d ? new Date(d).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "—";

export function AdversarialReview({
  courseId,
  loaded,
  history,
}: {
  courseId: string;
  loaded: LoadedReview | null;
  history: CourseReview[];
}) {
  if (!loaded) {
    return (
      <section className="rv">
        <div className="severity-head">
          <h2>Adversarial review</h2>
        </div>
        <p className="small dim">
          No review yet. Every build now has a second agent attack each lesson against
          your sources, the author agent fix or disprove each finding, and the record
          land here.
        </p>
      </section>
    );
  }

  const { review, events, check } = loaded;
  const lessons = reviewView(events);
  const status = STATUS[review.status];
  const s = review.summary;

  return (
    <section className="rv">
      <div className="severity-head">
        <h2>Adversarial review</h2>
        <span className="rv-chip" data-tone={status.tone}>
          {status.label}
        </span>
      </div>

      <p className="micro dim rv-meta">
        {review.version ? `Version ${review.version}` : "Not published"} · reviewer {review.reviewerModel} · author{" "}
        {review.authorModel} · {when(review.startedAt)} to {when(review.finishedAt)}
      </p>

      <div className="rv-integrity" data-ok={check.ok}>
        {check.ok ? <ShieldCheckIcon size={18} weight="fill" /> : <ShieldWarningIcon size={18} weight="fill" />}
        <span className="small">
          {check.ok ? (
            <>
              Audit trail intact: {check.count} entries, hash chain verified
              {review.headHash ? ` up to the closing entry (${review.headHash.slice(0, 12)}…)` : ", review still running"}.
            </>
          ) : (
            <>
              Audit trail does not verify at entry {check.seq}: {check.reason}. Treat this record as altered.
            </>
          )}
        </span>
        <a className="btn btn-sm btn-quiet" href={`/api/studio/${courseId}/reviews/${review.id}`} download>
          <DownloadSimpleIcon size={14} weight="bold" />
          Full trail (JSON)
        </a>
      </div>

      {s && (
        <dl className="rv-counts">
          <div>
            <dt>Findings</dt>
            <dd className="num">{s.findings}</dd>
          </div>
          <div>
            <dt>Fixed</dt>
            <dd className="num">{s.fixed}</dd>
          </div>
          <div>
            <dt>Kept, with proof</dt>
            <dd className="num">{s.upheld}</dd>
          </div>
          <div data-tone={s.unresolved ? "bad" : undefined}>
            <dt>Unresolved</dt>
            <dd className="num">{s.unresolved}</dd>
          </div>
          <div data-tone={s.unreviewed ? "warn" : undefined}>
            <dt>Not reviewed</dt>
            <dd className="num">{s.unreviewed}</dd>
          </div>
          <div>
            <dt>Rounds</dt>
            <dd className="num">{s.rounds}</dd>
          </div>
        </dl>
      )}

      <div className="rv-lessons">
        {lessons.map((l) => (
          <LessonBlock key={l.lessonId} lesson={l} />
        ))}
      </div>

      {history.length > 1 && (
        <details className="rv-history">
          <summary className="small">Earlier reviews ({history.length - 1})</summary>
          <ul>
            {history
              .filter((h) => h.id !== review.id)
              .map((h) => (
                <li key={h.id} className="small">
                  <Link href={`/studio/${courseId}/review?review=${h.id}`}>
                    {when(h.startedAt)} · {h.version ? `v${h.version}` : "unpublished"} · {STATUS[h.status].label}
                    {h.summary ? ` · ${h.summary.findings} findings, ${h.summary.unresolved} unresolved` : ""}
                  </Link>
                </li>
              ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function LessonBlock({ lesson }: { lesson: LessonView }) {
  const unresolved = lesson.findings.filter((f) => f.state === "unresolved" || f.state === "open").length;
  const fixed = lesson.findings.filter((f) => f.state === "fixed").length;
  const upheld = lesson.findings.filter((f) => f.state === "upheld").length;
  const verdict = !lesson.reviewed
    ? "not reviewed"
    : lesson.findings.length === 0
      ? "no findings"
      : [fixed && `${fixed} fixed`, upheld && `${upheld} kept with proof`, unresolved && `${unresolved} unresolved`]
          .filter(Boolean)
          .join(", ");

  return (
    <details className="rv-lesson" open={unresolved > 0 || !lesson.reviewed}>
      <summary>
        {!lesson.reviewed || unresolved ? (
          <WarningCircleIcon size={16} weight="fill" className="rv-ico-warn" />
        ) : (
          <CheckCircleIcon size={16} weight="fill" className="rv-ico-ok" />
        )}
        <span className="rv-lesson-title">
          {lesson.lessonId}. {lesson.title}
        </span>
        <span className="micro dim">
          {verdict}
          {lesson.revised ? " · revised" : ""}
        </span>
      </summary>

      <div className="rv-lesson-body">
        {lesson.notes.map((n) => (
          <p key={n.seq} className="micro rv-note" data-kind={n.kind}>
            <span className="rv-seq">#{n.seq}</span> Host: {n.text}
          </p>
        ))}

        {lesson.findings.map((f) => (
          <FindingBlock key={f.id} finding={f} />
        ))}

        {lesson.revisions.map((r) => (
          <details key={r.seq} className="rv-revision">
            <summary className="small">
              <span className="rv-seq">#{r.seq}</span> Revision in round {r.round}
            </summary>
            <div className="diff">
              {r.diff.map((d, i) =>
                d.kind === "gap" ? (
                  <div key={i} className="diff-line rv-gap">
                    … {d.text}
                  </div>
                ) : (
                  <div key={i} className="diff-line" data-kind={d.kind}>
                    {d.kind === "add" ? "+ " : d.kind === "del" ? "- " : "  "}
                    {d.text}
                  </div>
                ),
              )}
            </div>
          </details>
        ))}

        {lesson.discarded.length > 0 && (
          <details className="rv-discarded">
            <summary className="micro dim">Findings the host discarded ({lesson.discarded.length})</summary>
            {lesson.discarded.map((d) => (
              <div key={d.seq} className="micro rv-discard">
                <span className="rv-seq">#{d.seq}</span> Round {d.round}: “{d.quote}” — {d.problem}
                <br />
                <span className="dim">Why: {d.reasons.join("; ")}</span>
              </div>
            ))}
          </details>
        )}
      </div>
    </details>
  );
}

function FindingBlock({ finding: f }: { finding: FindingView }) {
  const state = STATE[f.state];
  return (
    <article className="rv-finding" data-severity={f.severity}>
      <header className="rv-finding-head">
        <span className="rv-chip" data-tone={f.severity === "blocking" ? "bad" : f.severity === "major" ? "warn" : "info"}>
          {f.severity}
        </span>
        <span className="micro dim">
          {f.category} · {f.id} · raised in round {f.round} · <span className="rv-seq">#{f.seq}</span>
        </span>
        <span className="rv-chip rv-state" data-tone={state.tone}>
          {state.label}
        </span>
      </header>
      <blockquote className="rv-quote">{f.quote}</blockquote>
      <p className="small">{f.problem}</p>
      <Evidence items={f.evidence} />
      {f.suggestion && <p className="micro dim">Suggested: {f.suggestion}</p>}

      {f.thread.length > 0 && (
        <ol className="rv-thread">
          {f.thread.map((t) => (
            <li key={t.seq} data-actor={t.actor} data-label={t.label ?? undefined}>
              <span className="micro rv-who">
                <span className="rv-seq">#{t.seq}</span> {ACTOR[t.actor] ?? t.actor}
                {t.round ? `, round ${t.round}` : ""}
                {t.label ? `: ${t.label}` : ""}
              </span>
              <span className="small">{t.text}</span>
              <Evidence items={t.evidence} />
            </li>
          ))}
        </ol>
      )}
      {f.closedWhy && <p className="micro dim rv-closed">{f.closedWhy}</p>}
    </article>
  );
}

function Evidence({ items }: { items: EvidenceView[] }) {
  if (!items.length) return null;
  return (
    <ul className="rv-evidence">
      {items.map((e, i) => (
        <li key={i} className="micro" data-verified={e.verified}>
          <span className="rv-verified">{e.verified ? "found in" : "NOT found in"}</span>{" "}
          <code>{e.source}</code>: “{e.quote}”
        </li>
      ))}
    </ul>
  );
}
