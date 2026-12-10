/**
 * A review's trail, read back as something a person can follow: lessons, and
 * under each the findings with their whole argument (finding, answer, ruling,
 * whatever the host decided), the revisions as diffs, and what the host threw
 * out. Derived only from the events, so what it shows is what the chain
 * verifies. Studio rendered it; nothing does since Studio was removed.
 */
import type { ChainedEvent } from "./review-log";

export type FindingStateView = "open" | "fixed" | "upheld" | "unresolved";

export interface EvidenceView {
  source: string;
  quote: string;
  verified: boolean;
}

export interface ThreadItem {
  seq: number;
  at: string;
  actor: string;
  kind: string;
  round: number | null;
  /** The answer's action, or the ruling's verdict. */
  label: string | null;
  text: string;
  evidence: EvidenceView[];
}

export interface FindingView {
  id: string;
  seq: number;
  round: number;
  severity: string;
  category: string;
  quote: string;
  problem: string;
  suggestion: string;
  evidence: EvidenceView[];
  thread: ThreadItem[];
  state: FindingStateView;
  closedWhy: string | null;
}

export interface RevisionView {
  seq: number;
  round: number;
  diff: DiffLine[];
}

export interface LessonView {
  lessonId: number;
  title: string;
  reviewed: boolean;
  revised: boolean;
  findings: FindingView[];
  revisions: RevisionView[];
  discarded: { seq: number; round: number; reasons: string[]; quote: string; problem: string }[];
  notes: { seq: number; kind: string; text: string }[];
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : null);

function evidenceOf(v: unknown): EvidenceView[] {
  if (!Array.isArray(v)) return [];
  return v.map((e) => ({
    source: str((e as Record<string, unknown>)?.source),
    quote: str((e as Record<string, unknown>)?.quote),
    verified: (e as Record<string, unknown>)?.verified === true,
  }));
}

export function reviewView(events: ChainedEvent[]): LessonView[] {
  const lessons = new Map<number, LessonView>();
  const findings = new Map<string, FindingView>();
  const lessonOf = (id: number | null): LessonView | null => {
    if (id === null) return null;
    let l = lessons.get(id);
    if (!l) {
      l = { lessonId: id, title: `Lesson ${id}`, reviewed: false, revised: false, findings: [], revisions: [], discarded: [], notes: [] };
      lessons.set(id, l);
    }
    return l;
  };

  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const p = e.payload;
    const lesson = lessonOf(e.lessonId);
    const f = e.findingId ? findings.get(e.findingId) : undefined;
    const item = (label: string | null, text: string, evidence: EvidenceView[] = []): ThreadItem => ({
      seq: e.seq,
      at: e.at,
      actor: e.actor,
      kind: e.kind,
      round: num(p.round),
      label,
      text,
      evidence,
    });

    switch (e.kind) {
      case "lesson-opened":
        if (lesson) lesson.title = str(p.title) || lesson.title;
        break;
      case "lesson-closed":
        if (lesson) {
          lesson.reviewed = p.reviewed === true;
          lesson.revised = p.revised === true;
        }
        break;
      case "finding": {
        if (!lesson || !e.findingId) break;
        const view: FindingView = {
          id: e.findingId,
          seq: e.seq,
          round: num(p.round) ?? 1,
          severity: str(p.severity),
          category: str(p.category),
          quote: str(p.quote),
          problem: str(p.problem),
          suggestion: str(p.suggestion),
          evidence: evidenceOf(p.evidence),
          thread: [],
          state: "open",
          closedWhy: null,
        };
        findings.set(e.findingId, view);
        lesson.findings.push(view);
        break;
      }
      case "response":
        f?.thread.push(item(str(p.action), str(p.note), evidenceOf(p.evidence)));
        break;
      case "ruling":
        f?.thread.push(item(str(p.verdict), str(p.reason)));
        break;
      case "ruling-overridden":
        f?.thread.push(item("overridden", str(p.reason)));
        break;
      case "no-response":
        f?.thread.push(item(null, "The author did not answer this finding."));
        break;
      case "no-ruling":
        f?.thread.push(item(null, "The reviewer did not rule on this finding."));
        break;
      case "finding-closed":
        if (f) {
          const s = str(p.state);
          f.state = s === "fixed" || s === "upheld" || s === "unresolved" ? s : "open";
          f.closedWhy = str(p.why) || null;
        }
        break;
      case "revision":
        lesson?.revisions.push({ seq: e.seq, round: num(p.round) ?? 0, diff: lineDiff(str(p.before), str(p.after)) });
        break;
      case "finding-discarded": {
        const raw = (p.finding ?? {}) as Record<string, unknown>;
        lesson?.discarded.push({
          seq: e.seq,
          round: num(p.round) ?? 0,
          reasons: Array.isArray(p.reasons) ? p.reasons.map(str) : [],
          quote: str(raw.quote),
          problem: str(raw.problem),
        });
        break;
      }
      case "error":
        lesson?.notes.push({ seq: e.seq, kind: "error", text: `${str(p.stage)}: ${str(p.message)}` });
        break;
      case "revision-refused":
        lesson?.notes.push({ seq: e.seq, kind: "revision-refused", text: str(p.reason) });
        break;
      case "response-discarded":
        lesson?.notes.push({ seq: e.seq, kind: "response-discarded", text: str(p.reason) });
        break;
      case "note":
        lesson?.notes.push({ seq: e.seq, kind: "note", text: str(p.text) });
        break;
    }
  }
  return [...lessons.values()].sort((a, b) => a.lessonId - b.lessonId);
}

// --- Diff ----------------------------------------------------------------------

export interface DiffLine {
  kind: "same" | "add" | "del" | "gap";
  text: string;
}

/**
 * A line diff by longest common subsequence, with unchanged runs folded to a
 * little context. Lessons are a few hundred lines, so the quadratic table is
 * small; past a limit it falls back to showing both sides whole.
 */
export function lineDiff(before: string, after: string, context = 2): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > 4_000_000) {
    return [...a.map((text) => ({ kind: "del" as const, text })), ...b.map((text) => ({ kind: "add" as const, text }))];
  }
  const n = a.length;
  const m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const ops: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ops.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if (i < n && (j >= m || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      // Removals before additions, as a reader expects to see a change.
      ops.push({ kind: "del", text: a[i]! });
      i++;
    } else {
      ops.push({ kind: "add", text: b[j]! });
      j++;
    }
  }

  // Fold long unchanged runs, keeping `context` lines either side of a change.
  const keep = ops.map(() => false);
  ops.forEach((op, k) => {
    if (op.kind === "same") return;
    for (let d = Math.max(0, k - context); d <= Math.min(ops.length - 1, k + context); d++) keep[d] = true;
  });
  const out: DiffLine[] = [];
  let skipped = 0;
  ops.forEach((op, k) => {
    if (keep[k]) {
      if (skipped) out.push({ kind: "gap", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` });
      skipped = 0;
      out.push(op);
    } else {
      skipped++;
    }
  });
  if (skipped && out.length) out.push({ kind: "gap", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` });
  return out;
}
