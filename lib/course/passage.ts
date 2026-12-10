/**
 * Finding a passage the tutor quoted.
 *
 * The tutor reads a lesson as markdown and quotes it; the learner's pane shows
 * it rendered. The same words differ only in markup (backticks, emphasis,
 * link targets, heading marks) and in typography, so both sides go through one
 * normalisation and are compared as plain lowercase words. Client-safe: the
 * tool checks a quote against the lesson body with it, and the pane finds the
 * block to scroll to with it.
 */

/** At most this many characters of quote are kept. A passage, not a page. */
export const PASSAGE_MAX_CHARS = 240;

/** Markdown and typography out, plain lowercase words in. */
export function normalizePassage(text: string): string {
  return (
    text
      // [label](target) and ![alt](src) keep only what is shown.
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[‘’‛]/g, "'")
      .replace(/[“”‟]/g, '"')
      .replace(/[–—]/g, "-")
      // Markup characters, wherever they sit. Removed on both sides, so a
      // quote that keeps them and one that drops them both match.
      .replace(/[`*_~#>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  );
}

/** Whether the quote appears in the text, markup aside. */
export function containsPassage(text: string, quote: string): boolean {
  const q = normalizePassage(quote);
  return q.length > 0 && normalizePassage(text).includes(q);
}

/**
 * The quote's first words, for a second try when the whole quote spans two
 * blocks on screen (a sentence that runs into a list, say).
 */
export function passageLead(quote: string, words = 8): string {
  return normalizePassage(quote).split(" ").slice(0, words).join(" ");
}
