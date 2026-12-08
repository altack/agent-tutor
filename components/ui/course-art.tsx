import type { CSSProperties } from "react";
import type { Shape } from "@/lib/ui/course-theme";

/**
 * The soft shape in a course card's corner: a clover, a starburst, arches,
 * petals or a stack. Drawn in the course tone's decoration colour, partly off
 * the edge, so it reads as illustration rather than an icon.
 */
export function CourseArt({
  shape,
  className = "",
  style,
}: {
  shape: Shape;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={`ui-art ${className}`}
      style={style}
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPE[shape]}
    </svg>
  );
}

const STAR = (() => {
  const points: string[] = [];
  const spikes = 14;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? 58 : 47;
    const a = (Math.PI * i) / spikes;
    points.push(`${(60 + r * Math.sin(a)).toFixed(2)},${(60 - r * Math.cos(a)).toFixed(2)}`);
  }
  return points.join(" ");
})();

const SHAPE: Record<Shape, React.ReactNode> = {
  clover: (
    <g fill="currentColor">
      <circle cx="60" cy="30" r="30" />
      <circle cx="90" cy="60" r="30" />
      <circle cx="60" cy="90" r="30" />
      <circle cx="30" cy="60" r="30" />
      <rect x="30" y="30" width="60" height="60" />
    </g>
  ),
  burst: (
    <polygon
      points={STAR}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="6"
      strokeLinejoin="round"
    />
  ),
  arches: (
    <g fill="currentColor">
      <rect x="4" y="8" width="32" height="140" rx="16" />
      <rect x="44" y="0" width="32" height="140" rx="16" />
      <rect x="84" y="14" width="32" height="140" rx="16" />
    </g>
  ),
  petals: (
    <g fill="currentColor">
      {[0, 45, 90, 135].map((deg) => (
        <ellipse key={deg} cx="60" cy="60" rx="22" ry="58" transform={`rotate(${deg} 60 60)`} />
      ))}
    </g>
  ),
  stack: (
    <g fill="currentColor">
      <rect x="22" y="22" width="76" height="76" rx="22" transform="rotate(18 60 60)" />
      <rect x="8" y="8" width="56" height="56" rx="18" opacity="0.7" />
    </g>
  ),
};
