"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartLineUpIcon,
  EyeIcon,
  FilesIcon,
  ListNumbersIcon,
  RocketLaunchIcon,
  SealCheckIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react/dist/ssr";

export interface StudioNavProps {
  courseId: string;
  sourceCount: number;
  lessonCount: number;
  /** Number of blocking findings, so the nav can flag Review honestly. */
  blocking: number;
}

export function StudioNav({ courseId, sourceCount, lessonCount, blocking }: StudioNavProps) {
  const pathname = usePathname();
  const base = `/studio/${courseId}`;

  const items = [
    { href: base, label: "Overview", icon: SquaresFourIcon, exact: true },
    { href: `${base}/sources`, label: "Sources", icon: FilesIcon, count: sourceCount },
    {
      href: `${base}/curriculum`,
      label: "Curriculum",
      icon: ListNumbersIcon,
      count: lessonCount || undefined,
    },
    { href: `${base}/review`, label: "Review", icon: SealCheckIcon, flag: blocking > 0 },
    { href: `${base}/preview`, label: "Preview", icon: EyeIcon },
    { href: `${base}/publish`, label: "Publish", icon: RocketLaunchIcon },
    { href: `${base}/analytics`, label: "Analytics", icon: ChartLineUpIcon },
  ];

  return (
    <nav className="studio-nav" aria-label="Course sections">
      {items.map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className="studio-nav-link" data-active={active}>
            <it.icon size={16} weight={active ? "fill" : "regular"} />
            {it.label}
            {it.count !== undefined && <span className="studio-nav-count">{it.count}</span>}
            {it.flag && (
              <span
                className="studio-nav-flag"
                title={`${it.label} has items that block publishing`}
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
