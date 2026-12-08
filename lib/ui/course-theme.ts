/**
 * A course's look, derived from what it is: a pastel tone, a decorative shape
 * and a glyph. Deterministic, so a course wears the same colours on its card,
 * in the player and on its public page, with nothing stored.
 */

export const TONES = ["lav", "sky", "peach", "mint", "butter", "rose"] as const;
export type Tone = (typeof TONES)[number];

export const SHAPES = ["clover", "burst", "arches", "petals", "stack"] as const;
export type Shape = (typeof SHAPES)[number];

export type Glyph =
  | "code"
  | "data"
  | "design"
  | "language"
  | "math"
  | "science"
  | "security"
  | "business"
  | "book"
  | "layers";

export interface CourseTheme {
  tone: Tone;
  shape: Shape;
  glyph: Glyph;
}

/** FNV-1a, 32 bit. Stable across runtimes, which is all this needs. */
export function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const GLYPH_WORDS: [Glyph, RegExp][] = [
  ["security", /\b(security|auth\w*|rls|crypto\w*|owasp|permission\w*|policy|policies)\b/i],
  ["data", /\b(sql|postgres\w*|database\w*|data|query|queries|warehouse|analytics|pandas)\b/i],
  ["code", /\b(code|coding|program\w*|angular|react|vue|svelte|typescript|javascript|python|rust|golang|java|kotlin|swift|api|apis|signal\w*|ngrx|rxjs|node|css|html|git|docker|kubernetes)\b/i],
  ["design", /\b(design\w*|ui|ux|figma|typograph\w*|colou?r|layout|illustrat\w*)\b/i],
  ["language", /\b(italian|spanish|french|german|english|japanese|chinese|portuguese|language|conversation|grammar|vocabulary)\b/i],
  ["math", /\b(math\w*|algebra|calculus|statistic\w*|probabilit\w*|geometry)\b/i],
  ["science", /\b(physics|chemistry|biology|science|scientific|lab)\b/i],
  ["business", /\b(business|finance|marketing|sales|startup|strategy|accounting|product)\b/i],
];

const FALLBACK_GLYPHS: Glyph[] = ["layers", "book", "code", "design"];

export function courseTheme(seed: string, words: string[] = []): CourseTheme {
  const h = hash(seed);
  const text = words.join(" ");
  const glyph =
    GLYPH_WORDS.find(([, re]) => re.test(text))?.[0] ??
    FALLBACK_GLYPHS[(h >>> 11) % FALLBACK_GLYPHS.length]!;
  return {
    tone: TONES[h % TONES.length]!,
    shape: SHAPES[(h >>> 5) % SHAPES.length]!,
    glyph,
  };
}

/** A person's tone, for initials avatars. */
export function personTone(name: string): Tone {
  return TONES[hash(name) % TONES.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]![0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]![0] ?? "" : "";
  return (first + last).toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
