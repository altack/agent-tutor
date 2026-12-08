"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EyeIcon } from "@phosphor-icons/react/dist/ssr";

export interface StudioNavProps {
  courseId: string;
  sourceCount: number;
  lessonCount: number;
  /** Number of blocking findings, so the nav can flag Review honestly. */
  blocking: number;
}

/** The workspace tabs. A sliding underline marks where you are. */
export function StudioNav({ courseId, sourceCount, lessonCount, blocking }: StudioNavProps) {
  const pathname = usePathname();
  const base = `/studio/${courseId}`;

  const items = [
    { href: base, label: "Overview", exact: true },
    { href: `${base}/sources`, label: "Sources", count: sourceCount },
    { href: `${base}/curriculum`, label: "Curriculum", count: lessonCount || undefined },
    { href: `${base}/review`, label: "Review", flag: blocking > 0 },
    { href: `${base}/analytics`, label: "Insights" },
    { href: `${base}/publish`, label: "Publish" },
  ];

  return (
    <nav className="cs-tabs" aria-label="Course sections">
      {items.map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            className="cs-tab"
            aria-current={active ? "page" : undefined}
          >
            {it.label}
            {it.count !== undefined && <span className="cs-tab-count">{it.count}</span>}
            {it.flag && (
              <span className="cs-tab-flag" role="img" aria-label="has items that block publishing" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Preview sits with the header actions, but still shows when it is open. */
export function PreviewLink({ courseId }: { courseId: string }) {
  const pathname = usePathname();
  const href = `/studio/${courseId}/preview`;
  const active = pathname.startsWith(href);
  return (
    <Link href={href} className="ui-btn outline" aria-current={active ? "page" : undefined}>
      <EyeIcon size={16} /> Preview
    </Link>
  );
}
