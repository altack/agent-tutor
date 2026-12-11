/**
 * The sticker kit: the public pages' illustrations.
 *
 * Each sticker is flat colour inside a thick ink outline, often with a small
 * face, printed on white "paper" that is die-cut around its silhouette. The
 * paper is the same drawing again underneath, every part filled and stroked
 * white and wide (`.stk-cut` in marketing.css), so the border follows any
 * shape exactly and needs no filter. The shadow is a CSS drop-shadow.
 *
 * Every sticker is drawn in a 120-unit square; the view box leaves room for
 * the paper. Colours are the stickers' own, the same in light and dark: they
 * are objects on the page, not part of its theme.
 */
import type { ReactNode } from "react";

const INK = "#1f1c2e";
const SW = 3.5;

export const STICKER = {
  ink: INK,
  lime: "#c6f23a",
  yellow: "#ffd23f",
  gold: "#ffb81f",
  orange: "#ff9838",
  coral: "#ff6f4e",
  pink: "#ff8fcb",
  cheek: "#ff6f9c",
  violet: "#5a4ff3",
  violetDeep: "#3d33c9",
  lav: "#a99fff",
  skyPale: "#d6efff",
  mint: "#4fd6a0",
  cream: "#fffaf0",
  grey: "#d3cfe2",
  wood: "#ffdcb0",
} as const;
const C = STICKER;

type Pt = readonly [number, number];
const n2 = (n: number) => Math.round(n * 100) / 100;

/** A closed polygon with each corner rounded by about `r`. */
function rounded(points: readonly Pt[], r: number): string {
  const len = points.length;
  let d = "";
  points.forEach((p, i) => {
    const a = points[(i - 1 + len) % len]!;
    const b = points[(i + 1) % len]!;
    const ta = Math.min(r / Math.hypot(a[0] - p[0], a[1] - p[1]), 0.5);
    const tb = Math.min(r / Math.hypot(b[0] - p[0], b[1] - p[1]), 0.5);
    const p1 = [p[0] + (a[0] - p[0]) * ta, p[1] + (a[1] - p[1]) * ta];
    const p2 = [p[0] + (b[0] - p[0]) * tb, p[1] + (b[1] - p[1]) * tb];
    d += `${i === 0 ? "M" : "L"}${n2(p1[0]!)} ${n2(p1[1]!)} Q${n2(p[0])} ${n2(p[1])} ${n2(p2[0]!)} ${n2(p2[1]!)} `;
  });
  return `${d}Z`;
}

/** The corners of a star: `points` tips alternating with inner corners. */
function star(cx: number, cy: number, outer: number, inner: number, points: number, turn = -90): Pt[] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = ((turn + (i * 180) / points) * Math.PI) / 180;
    const r = i % 2 === 0 ? outer : inner;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });
}

/** A circle whose edge ripples: a bottle cap, a rosette. */
function scallop(cx: number, cy: number, r: number, depth: number, waves: number): string {
  const steps = waves * 12;
  let d = "";
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = r + depth * Math.cos(a * waves);
    d += `${i === 0 ? "M" : "L"}${n2(cx + rr * Math.cos(a))} ${n2(cy + rr * Math.sin(a))}`;
  }
  return `${d}Z`;
}

const line = { fill: "none", stroke: INK, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const shine = { fill: "none", stroke: "#fff", strokeWidth: 4, strokeLinecap: "round", opacity: 0.9 } as const;

/** Eyes, a smile and cheeks, centred on (x, y). */
function Face({ x, y, s = 1, eyes = "open" }: { x: number; y: number; s?: number; eyes?: "open" | "happy" }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {eyes === "open" ? (
        <>
          <ellipse cx={-8} cy={-2} rx={2.7} ry={3.6} fill={INK} />
          <ellipse cx={8} cy={-2} rx={2.7} ry={3.6} fill={INK} />
          <circle cx={-7} cy={-3.4} r={0.9} fill="#fff" />
          <circle cx={9} cy={-3.4} r={0.9} fill="#fff" />
        </>
      ) : (
        <>
          <path d="M-11.5 -1 q3.5 -5 7 0" {...line} strokeWidth={2.8} />
          <path d="M4.5 -1 q3.5 -5 7 0" {...line} strokeWidth={2.8} />
        </>
      )}
      <path d="M-5 5 q5 5.5 10 0" {...line} strokeWidth={2.8} />
      <ellipse cx={-14.5} cy={4.5} rx={4.2} ry={2.7} fill={C.cheek} opacity={0.75} />
      <ellipse cx={14.5} cy={4.5} rx={4.2} ry={2.7} fill={C.cheek} opacity={0.75} />
    </g>
  );
}

/** The paper and the print: the same drawing twice. */
function Sticker({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="-14 -14 148 148" className={`stk ${className}`} aria-hidden="true" focusable="false">
      <g className="stk-cut">{children}</g>
      <g>{children}</g>
    </svg>
  );
}

type Props = { className?: string };

export function StarSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d={rounded(star(60, 64, 54, 26, 5), 8)} fill={C.yellow} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M56 26 L59.5 18" {...shine} />
      <Face x={60} y={66} />
    </Sticker>
  );
}

export function SunSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d={rounded(star(60, 60, 58, 43, 12), 5)} fill={C.orange} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <circle cx={60} cy={60} r={33} fill={C.yellow} stroke={INK} strokeWidth={SW} />
      <path d="M37 52 q2 -10 12 -15" {...shine} />
      <Face x={60} y={62} s={1.1} eyes="happy" />
    </Sticker>
  );
}

/** "Aha": the moment it clicks. */
export function BulbSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d="M24 22 L15 13 M96 22 L105 13 M10 54 H0 M110 54 H120" {...line} strokeWidth={4} />
      <path
        d="M60 14 C84 14 99 32 99 53 C99 69 89 78 83 86 L82 93 L38 93 L37 86 C31 78 21 69 21 53 C21 32 36 14 60 14 Z"
        fill={C.yellow}
        stroke={INK}
        strokeWidth={SW}
        strokeLinejoin="round"
      />
      <rect x={38} y={93} width={44} height={9} rx={3.5} fill={C.grey} stroke={INK} strokeWidth={SW} />
      <rect x={41} y={102} width={38} height={8} rx={3.5} fill={C.grey} stroke={INK} strokeWidth={SW} />
      <path d="M50 110 H70 Q68 117 60 117 Q52 117 50 110 Z" fill={INK} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <path d="M33 48 q2 -14 15 -21" {...shine} strokeWidth={4.5} />
      <Face x={60} y={56} eyes="happy" />
    </Sticker>
  );
}

/** Curiosity itself, with a face. */
export function QuestionSticker({ className }: Props) {
  const hook = "M33 44 C33 24 48 12 63 12 C80 12 92 25 92 40 C92 56 76 61 68 67 C63 71 62 75 62 81";
  return (
    <Sticker className={className}>
      <path d={hook} fill="none" stroke={INK} strokeWidth={30} strokeLinecap="round" strokeLinejoin="round" />
      <path d={hook} fill="none" stroke={C.coral} strokeWidth={23} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 36 q3 -11 11 -17" {...shine} strokeWidth={3.5} />
      <circle cx={62} cy={106} r={12.5} fill={C.coral} stroke={INK} strokeWidth={SW} />
      <g transform="rotate(14 74 22)">
        <ellipse cx={67} cy={17} rx={2.5} ry={3.3} fill={INK} />
        <ellipse cx={81} cy={17} rx={2.5} ry={3.3} fill={INK} />
        <path d="M70 23.5 q4 4 8 0" {...line} strokeWidth={2.6} />
      </g>
    </Sticker>
  );
}

/** A speech bubble with a word in it: "why?" by default. */
export function BubbleSticker({ className, word = "why?" }: Props & { word?: string }) {
  return (
    <Sticker className={className}>
      <path
        d="M26 20 H94 Q112 20 112 38 V64 Q112 82 94 82 H50 L27 102 L33 82 H26 Q8 82 8 64 V38 Q8 20 26 20 Z"
        fill={C.violet}
        stroke={INK}
        strokeWidth={SW}
        strokeLinejoin="round"
      />
      <path d="M19 40 q1 -9 10 -11" {...shine} strokeWidth={3.5} opacity={0.55} />
      <text
        x={60}
        y={62}
        textAnchor="middle"
        fill="#fff"
        fontFamily="Poppins, ui-sans-serif, sans-serif"
        fontWeight={700}
        fontSize={word.length > 4 ? 26 : 30}
        letterSpacing={-0.5}
      >
        {word}
      </text>
    </Sticker>
  );
}

/** A rosette with two lines of text on it. */
export function BadgeSticker({ className, lines = ["stay", "curious"] }: Props & { lines?: [string, string] }) {
  return (
    <Sticker className={className}>
      <path d={scallop(60, 60, 54, 3.6, 18)} fill={C.lime} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <circle cx={60} cy={60} r={43} fill="none" stroke={INK} strokeWidth={2.4} strokeDasharray="5 5.4" />
      <g transform="rotate(-12 60 60)" fill={INK} fontFamily="Poppins, ui-sans-serif, sans-serif" fontWeight={700} textAnchor="middle">
        <text x={60} y={57} fontSize={21} letterSpacing={-0.6}>
          {lines[0]}
        </text>
        <text x={60} y={78} fontSize={17} letterSpacing={-0.4}>
          {lines[1]}
        </text>
      </g>
    </Sticker>
  );
}

export function MagnifierSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d="M80 80 L105 105" fill="none" stroke={INK} strokeWidth={22} strokeLinecap="round" />
      <path d="M80 80 L105 105" fill="none" stroke={C.coral} strokeWidth={15} strokeLinecap="round" />
      <circle cx={49} cy={49} r={37} fill={C.violet} stroke={INK} strokeWidth={SW} />
      <circle cx={49} cy={49} r={26} fill={C.skyPale} stroke={INK} strokeWidth={3} />
      <path d="M33 47 q2 -11 13 -15" {...shine} strokeWidth={5} />
      <circle cx={34} cy={57} r={2.6} fill="#fff" />
      <path d={rounded(star(60, 58, 8, 3, 4), 1)} fill={C.lav} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
    </Sticker>
  );
}

/** A mortarboard: the course, finished. */
export function CapSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d="M31 56 V80 Q60 97 89 80 V56 Z" fill={C.violetDeep} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d={rounded([[60, 20], [116, 45], [60, 70], [4, 45]], 5)} fill={C.violet} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M28 43 L55 31" {...shine} strokeWidth={3.5} opacity={0.5} />
      <path d="M60 45 Q86 49 101 55 V80" {...line} />
      <circle cx={60} cy={45} r={4.5} fill={C.lime} stroke={INK} strokeWidth={2.6} />
      <rect x={95} y={78} width={12} height={22} rx={4} fill={C.lime} stroke={INK} strokeWidth={3} />
      <path d="M98 92 V99 M101 92 V99 M104 92 V99" {...line} strokeWidth={1.8} />
    </Sticker>
  );
}

export function PencilSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <g transform="rotate(-38 60 60)">
        <path d="M11 49 H25 V71 H11 Q4 71 4 64 V56 Q4 49 11 49 Z" fill={C.pink} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
        <rect x={25} y={48} width={12} height={24} rx={2} fill={C.grey} stroke={INK} strokeWidth={SW} />
        <path d="M29 49 V71 M33 49 V71" {...line} strokeWidth={1.8} />
        <rect x={37} y={49} width={53} height={22} fill={C.yellow} stroke={INK} strokeWidth={SW} />
        <path d="M37 60 H90" {...line} strokeWidth={1.8} opacity={0.35} />
        <path d="M90 49 L114 60 L90 71 Z" fill={C.wood} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
        <path d="M106 56.4 L114 60 L106 63.6 Z" fill={INK} stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
        <path d="M42 53.5 H70" {...shine} strokeWidth={3} opacity={0.75} />
      </g>
    </Sticker>
  );
}

/** For lessons you can listen to. */
export function HeadphonesSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d="M22 76 V60 A38 38 0 0 1 98 60 V76" fill="none" stroke={INK} strokeWidth={14} strokeLinecap="round" />
      <path d="M22 76 V60 A38 38 0 0 1 98 60 V76" fill="none" stroke={C.lav} strokeWidth={7.5} strokeLinecap="round" />
      <rect x={9} y={62} width={25} height={42} rx={11} fill={C.pink} stroke={INK} strokeWidth={SW} />
      <rect x={28} y={69} width={10} height={28} rx={5} fill={C.violet} stroke={INK} strokeWidth={3} />
      <rect x={86} y={62} width={25} height={42} rx={11} fill={C.pink} stroke={INK} strokeWidth={SW} />
      <rect x={82} y={69} width={10} height={28} rx={5} fill={C.violet} stroke={INK} strokeWidth={3} />
      <path d="M14 76 q1 -6 6 -8" {...shine} strokeWidth={3} />
      <path d="M50 52 V30 L66 26 V48" {...line} strokeWidth={3} />
      <ellipse cx={46.5} cy={52} rx={5} ry={4} fill={INK} />
      <ellipse cx={62.5} cy={48} rx={5} ry={4} fill={INK} />
    </Sticker>
  );
}

/** Your own material: an open book with a ribbon. */
export function BookSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <path d="M4 34 V98 C28 93 47 96 60 104 C73 96 92 93 116 98 V34 Z" fill={C.coral} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M60 32 C47 22 27 20 11 25 V90 C27 86 47 88 60 97 Z" fill={C.cream} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M60 32 C73 22 93 20 109 25 V90 C93 86 73 88 60 97 Z" fill={C.cream} stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M20 40 C30 37 40 38 50 42 M20 52 C30 49 40 50 50 54 M20 64 C28 61 36 62 44 65" {...line} strokeWidth={2.2} opacity={0.4} />
      <path d="M70 42 C80 38 90 37 100 40 M70 54 C80 50 90 49 100 52" {...line} strokeWidth={2.2} opacity={0.4} />
      <path d="M86 23 V52 L91.5 46 L97 52 V22" fill={C.violet} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <Face x={80} y={74} s={0.8} eyes="happy" />
    </Sticker>
  );
}

/** The locked box code runs in. */
export function LockSticker({ className }: Props) {
  const shackle = "M38 56 V40 A22 22 0 0 1 82 40 V56";
  return (
    <Sticker className={className}>
      <path d={shackle} fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" />
      <path d={shackle} fill="none" stroke={C.grey} strokeWidth={8} strokeLinecap="round" />
      <rect x={20} y={52} width={80} height={60} rx={16} fill={C.mint} stroke={INK} strokeWidth={SW} />
      <path d="M30 66 q1 -6 7 -7" {...shine} strokeWidth={4} />
      <Face x={60} y={80} s={1.15} />
    </Sticker>
  );
}

/** A map pin: what stays where you put it. */
export function PinSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <ellipse cx={60} cy={113} rx={18} ry={5} fill={C.violetDeep} stroke={INK} strokeWidth={3} />
      <path
        d="M60 110 C60 110 22 72 22 46 A38 38 0 0 1 98 46 C98 72 60 110 60 110 Z"
        fill={C.coral}
        stroke={INK}
        strokeWidth={SW}
        strokeLinejoin="round"
      />
      <circle cx={60} cy={46} r={22} fill={C.cream} stroke={INK} strokeWidth={3} />
      <path d="M31 38 q3 -12 14 -18" {...shine} strokeWidth={4.5} />
      <Face x={60} y={48} s={0.9} eyes="happy" />
    </Sticker>
  );
}

/** A small four-point twinkle, to fill a gap. */
export function SparkSticker({ className, color = C.lime }: Props & { color?: string }) {
  return (
    <Sticker className={className}>
      <path d={rounded(star(60, 60, 50, 15, 4), 4)} fill={color} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
    </Sticker>
  );
}

/** A tick in a circle: done, checked. */
export function CheckSticker({ className }: Props) {
  return (
    <Sticker className={className}>
      <circle cx={60} cy={60} r={48} fill={C.mint} stroke={INK} strokeWidth={5} />
      <path d="M38 62 L53 77 L83 44" {...line} strokeWidth={9} />
    </Sticker>
  );
}

/* -- The pixel sky ------------------------------------------------------- */

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const sx = (x - xi) * (x - xi) * (3 - 2 * (x - xi));
  const sy = (y - yi) * (y - yi) * (3 - 2 * (y - yi));
  const top = hash(xi, yi, seed) + (hash(xi + 1, yi, seed) - hash(xi, yi, seed)) * sx;
  const bottom = hash(xi, yi + 1, seed) + (hash(xi + 1, yi + 1, seed) - hash(xi, yi + 1, seed)) * sx;
  return top + (bottom - top) * sy;
}

export interface SkyOptions {
  cols: number;
  rows: number;
  seed: number;
  /** Where the copy sits, kept nearly clear: a centre and radii, in cells. */
  clear?: { x: number; y: number; rx: number; ry: number; keep?: number };
  /** Higher draws less sky. */
  threshold?: number;
}

/** Four shades of square clouds: one path per shade, runs merged. */
function skyPaths({ cols, rows, seed, clear, threshold = 0.5 }: SkyOptions): string[] {
  const cuts = [threshold, threshold + 0.07, threshold + 0.14, threshold + 0.21];
  const paths = cuts.map(() => "");
  for (let y = 0; y < rows; y++) {
    let run = -1;
    let runStart = 0;
    const flush = (end: number) => {
      if (run >= 0) paths[run] += `M${runStart} ${y}h${end - runStart}v1h-${end - runStart}z`;
    };
    for (let x = 0; x <= cols; x++) {
      let level = -1;
      if (x < cols) {
        let v = 0.62 * noise(x / 7.5, y / 6.5, seed) + 0.38 * noise(x / 3.1, y / 2.9, seed + 7);
        if (clear) {
          const d = Math.hypot((x - clear.x) / clear.rx, (y - clear.y) / clear.ry);
          if (d < 1) v -= (clear.keep ?? 0.28) * (1 - d * d);
        }
        for (let k = cuts.length - 1; k >= 0; k--) {
          if (v > cuts[k]!) {
            level = k;
            break;
          }
        }
      }
      if (level !== run) {
        flush(x);
        run = level;
        runStart = x;
      }
    }
  }
  return paths;
}

/**
 * A field of soft square clouds behind a section, the same on every render
 * for a given seed. Drawn in cells, so it stays crisp at any size.
 */
export function PixelSky({ className = "", ...options }: SkyOptions & { className?: string }) {
  const paths = skyPaths(options);
  return (
    <svg
      className={`mk-sky ${className}`}
      viewBox={`0 0 ${options.cols} ${options.rows}`}
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} className={`mk-sky-${i + 1}`} />
      ))}
    </svg>
  );
}
