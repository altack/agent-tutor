/**
 * Source pictures in a lesson body: the `:::figure <id>` block, what the
 * writer is told about it, and the clean-up after it has written.
 *
 *   :::figure 3f9a0c1b2d4e5f60
 *   The Order API only publishes; the two workers never call each other.
 *   :::
 *
 * The body is the caption, written by the lesson's author: the one thing to
 * take from the picture. Where it came from is added by the reader, from the
 * picture's record, so a caption cannot misattribute it.
 */

/** One figure block: its id and its whole text, as it appears in the body. */
const FIGURE_BLOCK = /^:::[ \t]*figure[ \t]*([^\n]*)\n(?:[\s\S]*?\n)??:::[ \t]*$/gm;

/** The figure ids a body places, in order, repeats included. */
export function figureIds(content: string): string[] {
  return Array.from(content.matchAll(FIGURE_BLOCK), (m) => m[1]!.trim());
}

/**
 * The body with only the figures it may show: known ids, each once. A block
 * naming a picture that was dropped, never read or never existed goes whole,
 * caption with it, rather than leave a caption under nothing.
 */
export function keepFigures(
  content: string,
  allowed: ReadonlySet<string>,
): { content: string; ids: string[]; removed: number } {
  const ids: string[] = [];
  let removed = 0;
  const out = content.replace(FIGURE_BLOCK, (block, rawId: string) => {
    const id = rawId.trim();
    if (!allowed.has(id) || ids.includes(id)) {
      removed++;
      return "";
    }
    ids.push(id);
    return block;
  });
  return { content: removed ? out.replace(/\n{3,}/g, "\n\n") : out, ids, removed };
}

/**
 * What the lesson writer is told when its sources carry pictures. Each rule
 * is one of the design's (docs/design/images-and-repositories.md, Part 1).
 */
export const FIGURE_RULES = [
  "Figures. The sources contain <figure id=...> blocks: pictures from the original documents,",
  "already looked at and checked for you. This adds one lesson block to the ones above, and it",
  "is the only way to show a picture:",
  "  :::figure <id>",
  "  One sentence: what to take from the picture, in key terms. This is its caption.",
  "  :::",
  "- Show a figure only where it carries what the lesson teaches: a structure or a flow, a chart",
  "  the lesson discusses, a real screen the learner will meet. Leave out the rest, and never",
  "  show one the lesson does not talk about. One complex figure per ## section at most.",
  "- Place it right after the paragraph that introduces it. Before a complex one, name its parts",
  "  in the text, so the learner knows what they are looking at.",
  "- Point at it, using the words printed on it: 'in the diagram, follow the arrow from Order API",
  "  to the orders queue'. Do not number figures; the reader does.",
  "- Give the learner one thing to do with it, as a question in the prose: trace a path, predict",
  "  what happens, or explain one connection.",
  "- Say about a picture only what its block states. Its 'Not certain' items must not be",
  "  claimed. Where a picture and the text disagree, follow the text.",
  "- Send the learner to find, follow or count only what the block lists under 'Printed on it'",
  "  or 'Connections'. A part the text names but the picture does not show is not in it: say the",
  "  picture leaves it out, never ask the learner to find it there.",
  "- Copy the id exactly. Never invent one, and never write markdown images or HTML.",
].join("\n");
