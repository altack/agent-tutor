"use client";

import { useEffect, useRef } from "react";
import { SparkleIcon } from "@phosphor-icons/react/dist/ssr";
import { markUpdateSeen } from "@/app/actions/progress";
import type { UpdateNotice as Notice } from "@/lib/course/updates";

const SHOWN = 6;

function Titles({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  const more = items.length - SHOWN;
  return (
    <div className="upd-list">
      <p>{label}</p>
      <ul>
        {items.slice(0, SHOWN).map((t, i) => (
          <li key={`${i}-${t}`}>{t}</li>
        ))}
        {more > 0 && <li className="upd-more">and {more} more</li>}
      </ul>
    </div>
  );
}

/**
 * What changed since the version the learner was on, shown once when they
 * arrive on the newer one. Closing it, however, marks it seen.
 */
export function UpdateNotice({ sessionId, notice }: { sessionId: string; notice: Notice }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="ui-dialog upd"
      aria-labelledby="upd-title"
      onClose={() => void markUpdateSeen({ sessionId }).catch(() => {})}
    >
      <p className="upd-kicker">
        <SparkleIcon size={14} weight="fill" /> v{notice.from} → v{notice.to}
      </p>
      <h2 id="upd-title">This course has been updated</h2>
      {notice.steps.map((step) => (
        <section key={step.version} className="upd-step">
          {notice.steps.length > 1 && <h3>v{step.version}</h3>}
          {step.summary && <p className="upd-summary">{step.summary}</p>}
          <Titles label="New lessons" items={step.added} />
          <Titles label={step.kind === "rebuild" ? "Rewritten" : "Corrected"} items={step.changed} />
          <Titles label="No longer in the course" items={step.removed} />
        </section>
      ))}
      <p className="upd-carry">
        Your progress came with you: <b>{notice.done}</b> of {notice.total} lessons done. A lesson that is new, or
        teaches something you haven&apos;t covered, isn&apos;t marked done. Your chat and finished checks came along too.
      </p>
      <form method="dialog" className="upd-actions">
        <button type="submit" className="ui-btn primary" autoFocus>
          Continue
        </button>
      </form>
    </dialog>
  );
}
