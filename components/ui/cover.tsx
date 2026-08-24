import { coverSpec, type CoverSpec, type MotifKind } from "@/lib/brand/cover";

/**
 * The cover artwork renderer.
 *
 * Server component, no hooks, no randomness at render time - the whole spec
 * comes from the seed, so the markup is identical on the server and the client
 * and there is nothing to hydrate.
 *
 * Six motifs, each drawn against a flat wash. Flat on purpose: a soft gradient
 * would read as decoration, and the point of the series is that a shelf of
 * these looks like a publisher's catalogue rather than a folder of wallpapers.
 */

type Shape = "wide" | "square" | "banner" | "default";

const RATIO_CLASS: Record<Shape, string> = {
  default: "cover",
  wide: "cover cover-wide",
  square: "cover cover-square",
  banner: "cover cover-banner",
};

const W = 300;
const H = 200;

function Arcs({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA } = spec;
  const rings = 4 + Math.round(density * 5);
  const cx = seedA > 0.5 ? 0 : W;
  const cy = seedA > 0.5 ? H : 0;
  return (
    <g>
      {Array.from({ length: rings }, (_, i) => {
        const r = ((i + 1) / rings) * W * 0.92;
        return (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={i % 3 === 0 ? p.a2 : p.a1}
            strokeOpacity={i % 3 === 0 ? 0.9 : 0.5}
            strokeWidth={i % 3 === 0 ? 3 : 1.25}
          />
        );
      })}
    </g>
  );
}

function Bars({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA, seedB } = spec;
  const count = 7 + Math.round(density * 9);
  const gap = W / count;
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const t = (Math.sin(i * (1.4 + seedA) + seedB * 6) + 1) / 2;
        const h = H * (0.16 + t * 0.72);
        const accent = i % 4 === 1;
        return (
          <rect
            key={i}
            x={i * gap + gap * 0.18}
            y={H - h}
            width={gap * 0.64}
            height={h}
            fill={accent ? p.a2 : p.a1}
            opacity={accent ? 0.95 : 0.42}
            rx={1.5}
          />
        );
      })}
    </g>
  );
}

function Grid({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA } = spec;
  const cols = 9 + Math.round(density * 8);
  const rows = Math.max(4, Math.round(cols * (H / W)));
  const dx = W / cols;
  const dy = H / rows;
  const dots: React.ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const emphasised = (r * 7 + c * 13 + Math.floor(seedA * 50)) % 11 === 0;
      dots.push(
        <circle
          key={`${r}-${c}`}
          cx={dx * (c + 0.5)}
          cy={dy * (r + 0.5)}
          r={emphasised ? 3.4 : 1.3}
          fill={emphasised ? p.a2 : p.a1}
          opacity={emphasised ? 0.95 : 0.4}
        />,
      );
    }
  }
  return <g>{dots}</g>;
}

function Rings({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA, seedB } = spec;
  const count = 3 + Math.round(density * 3);
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const t = i / count;
        return (
          <circle
            key={i}
            cx={W * (0.28 + seedA * 0.44)}
            cy={H * (0.3 + seedB * 0.4)}
            r={18 + t * H * 0.78}
            fill="none"
            stroke={i === count - 1 ? p.a2 : p.a1}
            strokeOpacity={0.28 + (1 - t) * 0.62}
            strokeWidth={i === count - 1 ? 3.5 : 1.5}
          />
        );
      })}
    </g>
  );
}

function Bands({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA } = spec;
  const count = 4 + Math.round(density * 6);
  const span = (W * 2) / count;
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const accent = (i + Math.floor(seedA * 4)) % 3 === 0;
        return (
          <rect
            key={i}
            x={-W * 0.5 + i * span}
            y={-H}
            width={span * (accent ? 0.36 : 0.16)}
            height={H * 3}
            fill={accent ? p.a2 : p.a1}
            opacity={accent ? 0.85 : 0.34}
          />
        );
      })}
    </g>
  );
}

function Nest({ spec }: { spec: CoverSpec }) {
  const { palette: p, density, seedA } = spec;
  const count = 3 + Math.round(density * 4);
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const inset = (i / count) * Math.min(W, H) * 0.46;
        return (
          <rect
            key={i}
            x={inset + W * 0.06}
            y={inset + H * 0.08}
            width={W * 0.88 - inset * 2}
            height={H * 0.84 - inset * 2}
            fill="none"
            stroke={i === 0 ? p.a2 : p.a1}
            strokeOpacity={i === 0 ? 0.9 : 0.34 + (1 - i / count) * 0.4}
            strokeWidth={i === 0 ? 3 : 1.4}
            rx={2}
            transform={`rotate(${(seedA - 0.5) * 8} ${W / 2} ${H / 2})`}
          />
        );
      })}
    </g>
  );
}

const MOTIF: Record<MotifKind, (p: { spec: CoverSpec }) => React.ReactElement> = {
  arcs: Arcs,
  bars: Bars,
  grid: Grid,
  rings: Rings,
  bands: Bands,
  nest: Nest,
};

export interface CoverProps {
  /** Stable identity for the artwork. The course slug is ideal. */
  seed: string;
  /** Free text that hints at the subject: name, tags, description. */
  subject?: string;
  shape?: Shape;
  className?: string;
  /**
   * Covers are decorative next to a visible title, which is the normal case,
   * so they are hidden from assistive tech unless a caller supplies a label.
   */
  label?: string;
}

export function Cover({ seed, subject = "", shape = "default", className, label }: CoverProps) {
  const spec = coverSpec(seed, subject);
  const Motif = MOTIF[spec.motif];
  const cls = className ? `${RATIO_CLASS[shape]} ${className}` : RATIO_CLASS[shape];

  return (
    <div className={cls} style={{ background: spec.palette.bg }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable="false"
      >
        <rect width={W} height={H} fill={spec.palette.bg} />
        <g transform={`rotate(${spec.rotation} ${W / 2} ${H / 2})`}>
          <Motif spec={spec} />
        </g>
      </svg>
    </div>
  );
}
