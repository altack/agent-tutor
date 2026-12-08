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
  running: { label: "Running", tone: "tone-lav" },
  passed: { label: "Passed", tone: "ok" },
  needs_attention: { label: "Needs attention", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
};

const STATE: Record<FindingView["state"], { label: string; tone: string }> = {
  fixed: { label: "Fixed", tone: "ok" },
  upheld: { label: "Kept: author proved it", tone: "tone-sky" },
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
      <section className="cs-panel cr cr-empty" aria-labelledby="cr-h">
        <div className="cs-panel-head">
          <h3 id="cr-h">Adversarial review</h3>
        </div>
        <p className="cs-panel-note">
          No review yet. Every build has a second agent attack each lesson against your sources, the author agent fix
          or disprove each finding, and the record lands here.
        </p>
      </section>
    );
  }

  const { review, events, check } = loaded;
  const lessons = reviewView(events);
  const status = STATUS[review.status];
  const s = review.summary;

  return (
    <section className="cr" aria-labelledby="cr-h">
      <div className="cr-top">
        <div>
          <h3 id="cr-h">
            Adversarial review <span className={`ui-badge ${status.tone}`}>{status.label}</span>
          </h3>
          <p className="cr-meta">
            {review.version ? `Version ${review.version}` : "Not published"} · reviewer {review.reviewerModel} ·
            author {review.authorModel} · {when(review.startedAt)} to {when(review.finishedAt)}
          </p>
        </div>
        <a className="ui-btn ghost sm" href={`/api/studio/${courseId}/reviews/${review.id}`} download>
          <DownloadSimpleIcon size={14} weight="bold" /> Full trail
        </a>
      </div>

      <div className="cr-integrity" data-ok={check.ok}>
        {check.ok ? <ShieldCheckIcon size={18} weight="fill" /> : <ShieldWarningIcon size={18} weight="fill" />}
        <span>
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
      </div>

      {s && (
        <dl className="cr-counts">
          <div>
            <dt>Findings</dt>
            <dd>{s.findings}</dd>
          </div>
          <div>
            <dt>Fixed</dt>
            <dd>{s.fixed}</dd>
          </div>
          <div>
            <dt>Kept, with proof</dt>
            <dd>{s.upheld}</dd>
          </div>
          <div data-tone={s.unresolved ? "bad" : undefined}>
            <dt>Unresolved</dt>
            <dd>{s.unresolved}</dd>
          </div>
          <div data-tone={s.unreviewed ? "warn" : undefined}>
            <dt>Not reviewed</dt>
            <dd>{s.unreviewed}</dd>
          </div>
          <div>
            <dt>Rounds</dt>
            <dd>{s.rounds}</dd>
          </div>
        </dl>
      )}

      <div className="cr-lessons">
        {lessons.map((l) => (
          <LessonBlock key={l.lessonId} lesson={l} />
        ))}
      </div>

      {history.length > 1 && (
        <details className="cr-history">
          <summary>Earlier reviews ({history.length - 1})</summary>
          <ul>
            {history
              .filter((h) => h.id !== review.id)
              .map((h) => (
                <li key={h.id}>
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
    <details className="cr-lesson" open={unresolved > 0 || !lesson.reviewed}>
      <summary>
        {!lesson.reviewed || unresolved ? (
          <WarningCircleIcon size={16} weight="fill" className="cr-ico-warn" />
        ) : (
          <CheckCircleIcon size={16} weight="fill" className="cr-ico-ok" />
        )}
        <span className="cr-lesson-title">
          {lesson.lessonId}. {lesson.title}
        </span>
        <span className="cr-verdict">
          {verdict}
          {lesson.revised ? " · revised" : ""}
        </span>
      </summary>

      <div className="cr-lesson-body">
        {lesson.notes.map((n) => (
          <p key={n.seq} className="cr-note" data-kind={n.kind}>
            <span className="cr-seq">#{n.seq}</span> Host: {n.text}
          </p>
        ))}

        {lesson.findings.map((f) => (
          <FindingBlock key={f.id} finding={f} />
        ))}

        {lesson.revisions.map((r) => (
          <details key={r.seq} className="cr-revision">
            <summary>
              <span className="cr-seq">#{r.seq}</span> Revision in round {r.round}
            </summary>
            <div className="cr-diff">
              {r.diff.map((d, i) =>
                d.kind === "gap" ? (
                  <div key={i} className="cr-diff-line cr-gap">
                    … {d.text}
                  </div>
                ) : (
                  <div key={i} className="cr-diff-line" data-kind={d.kind}>
                    {d.kind === "add" ? "+ " : d.kind === "del" ? "- " : "  "}
                    {d.text}
                  </div>
                ),
              )}
            </div>
          </details>
        ))}

        {lesson.discarded.length > 0 && (
          <details className="cr-discarded">
            <summary>Findings the host discarded ({lesson.discarded.length})</summary>
            {lesson.discarded.map((d) => (
              <div key={d.seq} className="cr-discard">
                <span className="cr-seq">#{d.seq}</span> Round {d.round}: “{d.quote}” — {d.problem}
                <br />
                <span className="cr-dim">Why: {d.reasons.join("; ")}</span>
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
    <article className="cr-finding" data-severity={f.severity}>
      <header className="cr-finding-head">
        <span className={`ui-badge ${f.severity === "blocking" ? "bad" : f.severity === "major" ? "warn" : ""}`}>
          {f.severity}
        </span>
        <span className="cr-dim">
          {f.category} · {f.id} · raised in round {f.round} · <span className="cr-seq">#{f.seq}</span>
        </span>
        <span className={`ui-badge cr-state ${state.tone}`}>
          {state.label}
        </span>
      </header>
      <blockquote className="cr-quote">{f.quote}</blockquote>
      <p className="cr-problem">{f.problem}</p>
      <Evidence items={f.evidence} />
      {f.suggestion && <p className="cr-dim">Suggested: {f.suggestion}</p>}

      {f.thread.length > 0 && (
        <ol className="cr-thread">
          {f.thread.map((t) => (
            <li key={t.seq} data-actor={t.actor} data-label={t.label ?? undefined}>
              <span className="cr-who">
                <span className="cr-seq">#{t.seq}</span> {ACTOR[t.actor] ?? t.actor}
                {t.round ? `, round ${t.round}` : ""}
                {t.label ? `: ${t.label}` : ""}
              </span>
              <span className="cr-text">{t.text}</span>
              <Evidence items={t.evidence} />
            </li>
          ))}
        </ol>
      )}
      {f.closedWhy && <p className="cr-dim cr-closed">{f.closedWhy}</p>}
    </article>
  );
}

function Evidence({ items }: { items: EvidenceView[] }) {
  if (!items.length) return null;
  return (
    <ul className="cr-evidence">
      {items.map((e, i) => (
        <li key={i} data-verified={e.verified}>
          <span className="cr-verified">{e.verified ? "found in" : "NOT found in"}</span>{" "}
          <code>{e.source}</code>: “{e.quote}”
        </li>
      ))}
    </ul>
  );
}
