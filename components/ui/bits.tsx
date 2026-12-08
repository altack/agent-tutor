import type { CSSProperties } from "react";
import { initials, personTone } from "@/lib/ui/course-theme";

/** Initials on a pastel picked from the name. */
export function Avatar({
  name,
  src,
  size = 36,
  className = "",
}: {
  name: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`ui-avatar tone-${personTone(name)} ${className}`}
      style={{ "--size": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      className="ui-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      style={{ "--value": `${pct}%` } as CSSProperties}
    >
      <span />
    </div>
  );
}

export function Ring({ value, size = 36, stroke = 3.5 }: { value: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg
      className="ui-ring"
      viewBox={`0 0 ${size} ${size}`}
      style={{ "--size": `${size}px`, "--stroke": `${stroke}px` } as CSSProperties}
      aria-hidden="true"
    >
      <circle className="track" cx={size / 2} cy={size / 2} r={r} />
      <circle
        className="value"
        cx={size / 2}
        cy={size / 2}
        r={r}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - v)}
      />
    </svg>
  );
}

export const LEVEL: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

export function duration(hours: number | null, lessons: number, minutes?: number): string {
  const total = minutes ?? (hours ? hours * 60 : lessons * 20);
  if (total < 90) return `${Math.max(5, Math.round(total / 5) * 5)} min`;
  const h = total / 60;
  return h < 10 ? `${Math.round(h * 2) / 2} hours` : `${Math.round(h)} hours`;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? "yesterday" : `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
