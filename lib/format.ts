/** Small presentation helpers, shared by server and client components. */

const RTF = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["week", 604_800_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/**
 * "3 hours ago". Takes an ISO string because Date objects do not cross the
 * server/client boundary intact, and `now` is injectable so tests do not
 * depend on the clock.
 */
export function relativeTime(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const delta = then - now;
  const abs = Math.abs(delta);
  if (abs < 45_000) return "just now";
  for (const [unit, ms] of UNITS) {
    if (abs >= ms) return RTF.format(Math.round(delta / ms), unit);
  }
  return RTF.format(Math.round(delta / 60_000), "minute");
}

/** 95 -> "1h 35m". Used wherever a course or lesson length is shown. */
export function duration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "-";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m}m`;
  if (!m) return `${h}h`;
  return `${h}h ${m}m`;
}

export function hours(h: number | null | undefined): string {
  if (!h || h <= 0) return "-";
  return h === 1 ? "1 hour" : `${h} hours`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function price(cents: number): string {
  return cents === 0 ? "Free" : `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

export function initials(nameOrEmail: string): string {
  const clean = nameOrEmail.split("@")[0] ?? "";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2);
  return `${parts[0]![0]}${parts[1]![0]}`;
}

/** Round a fraction to a whole percent, never returning 100 before it is done. */
export function percent(done: number, total: number): number {
  if (!total) return 0;
  const raw = (done / total) * 100;
  if (raw > 0 && raw < 1) return 1;
  if (raw > 99 && done < total) return 99;
  return Math.round(raw);
}
