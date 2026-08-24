/**
 * Cover artwork.
 *
 * Courses here are assembled by an agent from source material, so most of them
 * will never have a photograph. Stock imagery of laptops and lightbulbs would
 * be worse than none: it says nothing about the subject and it dates instantly.
 *
 * So the art direction is a series instead. Every course resolves to one wash,
 * one motif and one palette, derived from its slug, which means the same course
 * always looks the same, two courses rarely collide, and a marketplace of
 * machine-built courses still reads as curated rather than empty.
 *
 * Palettes are chosen by subject where the subject is knowable and by hash
 * otherwise, so a Postgres course and a watercolour course do not come out the
 * same colour by accident.
 */

export interface Palette {
  /** Stable id, also used for the category swatches. */
  id: string;
  bg: string;
  ink: string;
  a1: string;
  a2: string;
}

export const PALETTES: Palette[] = [
  { id: "evergreen", bg: "#0e3b2e", ink: "#edf3ef", a1: "#6fcfa5", a2: "#e9b949" },
  { id: "oxide", bg: "#3a1a12", ink: "#f6eae3", a1: "#e2703a", a2: "#f2c14e" },
  { id: "cobalt", bg: "#10264f", ink: "#e8eef9", a1: "#4c8df6", a2: "#7fd1d8" },
  { id: "plum", bg: "#351b34", ink: "#f5e9f2", a1: "#c86fa6", a2: "#f0c36b" },
  { id: "clay", bg: "#43301c", ink: "#f7eee1", a1: "#d99a4e", a2: "#8fb98a" },
  { id: "graphite", bg: "#1a1b20", ink: "#efeff2", a1: "#93a3b3", a2: "#dcdce2" },
  { id: "moss", bg: "#23331a", ink: "#eef3e8", a1: "#a3c46b", a2: "#e0d07a" },
  { id: "rose", bg: "#40151f", ink: "#fae9ec", a1: "#e0637c", a2: "#f0b36b" },
  { id: "lagoon", bg: "#0b3239", ink: "#e6f2f3", a1: "#45b7c4", a2: "#efcf6b" },
  { id: "sand", bg: "#2e2a20", ink: "#f5f0e4", a1: "#d8c27a", a2: "#a8b98e" },
];

const BY_ID = new Map(PALETTES.map((p) => [p.id, p]));

/**
 * Subject affinity. Deliberately coarse - it only has to stop a cooking course
 * and a database course from landing on the same palette, not classify the
 * world. Anything unmatched falls through to the hash, which is fine.
 */
const AFFINITY: [RegExp, string[]][] = [
  [
    /\b(code|coding|program|software|engineer|javascript|typescript|python|rust|golang|java|angular|react|vue|node|api|backend|frontend|devops|docker|kubernetes|git)\b/,
    ["cobalt", "lagoon", "graphite"],
  ],
  [
    /\b(data|database|sql|postgres|mysql|analytics|warehouse|query|schema|index|etl)\b/,
    ["lagoon", "cobalt", "evergreen"],
  ],
  [
    /\b(design|ux|ui|typography|brand|illustration|photo|photography|drawing|paint|colour|color|art)\b/,
    ["plum", "rose", "oxide"],
  ],
  [
    /\b(business|finance|investing|invest|money|market|marketing|startup|product|strategy|sales|account)\b/,
    ["graphite", "sand", "cobalt"],
  ],
  [
    /\b(language|spanish|italian|french|german|japanese|mandarin|portuguese|writing|grammar|essay|conversation)\b/,
    ["oxide", "clay", "rose"],
  ],
  [/\b(music|guitar|piano|singing|audio|sound|mixing|composition)\b/, ["plum", "rose", "sand"]],
  [/\b(cook|cooking|baking|food|recipe|kitchen|pastry|wine|coffee)\b/, ["clay", "oxide", "sand"]],
  [
    /\b(science|physics|chemistry|biology|math|maths|mathematics|statistics|calculus|astronomy|neuro)\b/,
    ["lagoon", "moss", "cobalt"],
  ],
  [
    /\b(habit|health|fitness|mindful|meditation|productivity|career|leadership|communication|personal)\b/,
    ["moss", "evergreen", "sand"],
  ],
  [
    /\b(craft|wood|woodworking|sewing|knit|ceramic|pottery|garden|gardening|repair|build)\b/,
    ["clay", "sand", "moss"],
  ],
  [/\b(history|philosophy|law|literature|academic|study|research|theory)\b/, ["sand", "graphite", "clay"]],
  [/\b(security|privacy|crypto|auth|threat|attack|defen[cs]e)\b/, ["graphite", "oxide", "cobalt"]],
];

export type MotifKind = "arcs" | "bars" | "grid" | "rings" | "bands" | "nest";

const MOTIFS: MotifKind[] = ["arcs", "bars", "grid", "rings", "bands", "nest"];

export interface CoverSpec {
  palette: Palette;
  motif: MotifKind;
  /** 0-360, quantised to 15 degrees so nothing lands at an ugly angle. */
  rotation: number;
  /** 0-1, drives how many elements the motif draws. */
  density: number;
  /** Deterministic per-cover jitter, 0-1. */
  seedA: number;
  seedB: number;
}

/** FNV-1a. Small, fast, and stable across processes, which matters because the
 *  server and the client must agree on the artwork. */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Successive independent-ish values from one seed. */
function splitmix(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function coverSpec(seed: string, subject = ""): CoverSpec {
  const h = hash(seed || "course");
  const next = splitmix(h);

  const hay = `${subject} ${seed}`.toLowerCase();
  let pool: Palette[] = PALETTES;
  for (const [re, ids] of AFFINITY) {
    if (re.test(hay)) {
      pool = ids.map((id) => BY_ID.get(id)).filter((p): p is Palette => Boolean(p));
      break;
    }
  }

  const palette = pool[Math.floor(next() * pool.length)] ?? PALETTES[0]!;
  const motif = MOTIFS[Math.floor(next() * MOTIFS.length)] ?? "arcs";

  return {
    palette,
    motif,
    rotation: Math.floor(next() * 24) * 15,
    density: 0.35 + next() * 0.55,
    seedA: next(),
    seedB: next(),
  };
}

/** Palette for a category strip, without building a whole cover. */
export function paletteFor(seed: string, subject = ""): Palette {
  return coverSpec(seed, subject).palette;
}
