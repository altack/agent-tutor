/**
 * The mark.
 *
 * A learning curve: one arc rising off a baseline with the learner as a dot at
 * the leading edge. It is drawn rather than imported because a wordmark is the
 * one piece of geometry a product has to own, and it stays legible at 20px.
 */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.5 20.5C3.5 11.5 8.5 6 16 4.6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M3.5 20.5h13"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.32"
      />
      <circle cx="18.6" cy="4.2" r="3.1" fill="var(--accent)" />
    </svg>
  );
}
