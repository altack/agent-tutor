/**
 * What the learner sends when they talk a lesson's check over with the tutor.
 *
 * A course widget reports each committed answer as `output({type:'answer'})`
 * with whatever shape its author chose; the builder asks for "what was asked
 * and what the learner picked", and in practice that is `{prompt, answer,
 * correct}` with the odd synonym. This turns the held answers into the message
 * a learner would have typed, so the dock shows a list rather than JSON and
 * the tutor reads it the same way. Anything that is not that shape is shown
 * compactly instead of being dropped.
 */

const MAX_ITEMS = 20;
const MAX_FIELD = 300;

function clip(s: string): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > MAX_FIELD ? `${flat.slice(0, MAX_FIELD - 1)}…` : flat;
}

function text(v: unknown): string | null {
  if (typeof v === "string") return v.trim() ? clip(v) : null;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) {
    return v.length ? clip(v.join(", ")) : null;
  }
  return null;
}

function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined) return o[k];
  return undefined;
}

function answerLine(a: unknown, n: number): string {
  if (a && typeof a === "object" && !Array.isArray(a)) {
    const o = a as Record<string, unknown>;
    const asked = text(pick(o, ["prompt", "question", "asked", "item", "case"]));
    const gave = text(pick(o, ["answer", "picked", "choice", "selected", "value", "given"]));
    const right = pick(o, ["correct", "right", "ok", "isCorrect"]);
    if (gave !== null) {
      const verdict = right === true ? ", which was right" : right === false ? ", which was not right" : "";
      return `${n}. ${asked ? `${asked} ` : ""}I picked **${gave}**${verdict}.`;
    }
  }
  const plain = text(a);
  return `${n}. ${plain ?? clip(JSON.stringify(a) ?? "")}`;
}

/** A check's score, when its result says one in a shape we recognise. */
export function checkScore(result: unknown): { got: number; of: number } | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const o = result as Record<string, unknown>;
  const got = pick(o, ["score", "correct", "right"]);
  const of = pick(o, ["total", "of", "outOf", "count"]);
  return typeof got === "number" && typeof of === "number" ? { got, of } : null;
}

function scoreLine(result: unknown): string | null {
  const s = checkScore(result);
  return s ? `I got ${s.got} of ${s.of}.` : null;
}

export function sharedAnswersMessage(checkTitle: string, answers: unknown[], result?: unknown): string {
  const lines = answers.slice(0, MAX_ITEMS).map((a, i) => answerLine(a, i + 1));
  if (answers.length > MAX_ITEMS) lines.push(`…and ${answers.length - MAX_ITEMS} more.`);
  const score = scoreLine(result);
  return [
    `My answers from the lesson's check "${clip(checkTitle)}". Can we go over them?`,
    "",
    ...lines,
    ...(score ? ["", score] : []),
  ].join("\n");
}
