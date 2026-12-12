/**
 * A finished lesson check, as the lesson pane receives it. Kept apart from
 * `checks.ts`, which talks to the database, so the pane can import it.
 */

/** The checkpoint's check id; a course widget's is its own id. */
export const CHECKPOINT = "checkpoint";

export interface SavedCheck {
  /** A widget's answers in order; the checkpoint's `{ question, pick }`. */
  answers: unknown[];
  result: unknown;
  shared: boolean;
}
