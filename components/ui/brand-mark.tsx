/**
 * The mark: a learning curve rising off a baseline, the learner as a dot at
 * the leading edge, on a dark tile. With `name`, the wordmark follows.
 */
export function BrandMark({ size = 30, name = true, className = "" }: { size?: number; name?: boolean; className?: string }) {
  return (
    <span className={`ui-brand ${className}`}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="var(--btn-bg)" />
        <path d="M8.5 23.5C8.5 15.5 12.5 11 19 9.8" stroke="var(--btn-ink)" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        <path d="M8.5 23.5h11" stroke="var(--btn-ink)" strokeWidth="2.6" strokeLinecap="round" strokeOpacity="0.35" />
        <circle cx="22" cy="9.4" r="3.4" fill="var(--lav-shape)" />
      </svg>
      {name ? <span className="ui-brand-name">AgentTutor</span> : null}
    </span>
  );
}
