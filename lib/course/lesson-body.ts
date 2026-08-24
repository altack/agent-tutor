/**
 * Presentation normalisation for a lesson body, applied on the way to the
 * reading pane and nowhere else.
 *
 * The pane renders the lesson title as its own `<h1>`, so `lib/course/
 * builder.ts` tells the writing model: "Do not include the lesson title as a
 * heading — the UI renders that already." That instruction is a request, not a
 * constraint. A model that ignores it — and the hand-written seed course, which
 * ignored it on all 35 lessons — puts the title on screen twice, at two sizes,
 * with the objectives block wedged between them. It reads as a broken course
 * rather than as a stray heading.
 *
 * So the instruction is enforced here as well as asked for there. Enforcement
 * is narrow on purpose: only a LEADING h1, and only when it is the title over
 * again. A lesson that opens with a genuine section heading keeps it.
 */

/** `# Lesson 12 — Custom updaters` and `# Custom updaters` both reduce to the same thing. */
function normalize(heading: string): string {
  return heading
    .replace(/^#+\s*/, "")
    .replace(/^lesson\s+\d+\s*[—–-]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function stripRedundantTitle(content: string, title: string): string {
  const lines = content.split("\n");
  const i = lines.findIndex((l) => l.trim() !== "");
  const first = lines[i];
  if (i === -1 || first === undefined) return content;

  // ATX h1 only. A setext underline (`Title\n=====`) would need the next line
  // too, and nothing produces those here.
  if (!/^#\s+\S/.test(first.trim())) return content;
  if (normalize(first) !== normalize(title)) return content;

  return lines
    .slice(i + 1)
    .join("\n")
    .replace(/^\n+/, "");
}
