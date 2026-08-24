"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BellIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  GearSixIcon,
  ListIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SignOutIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { signOut } from "@/app/actions/auth";
import type { Notice } from "@/lib/notifications";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useDismiss } from "@/components/ui/use-dismiss";
import { initials, relativeTime } from "@/lib/format";

export interface MastheadUser {
  email: string;
  name: string;
}

export interface MastheadProps {
  user: MastheadUser | null;
  notices: Notice[];
  /** Discovery surfaces put search in the bar; the player and Studio do not. */
  showSearch?: boolean;
}

const SEEN_KEY = "agent-tutor:notices-seen";

export function Masthead({ user, notices, showSearch = true }: MastheadProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [sheet, setSheet] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  // A sentinel plus IntersectionObserver, not a scroll listener: this runs once
  // per crossing rather than once per frame.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setScrolled(!entry?.isIntersecting), {
      threshold: 1,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Route changes close the sheet; leaving it open across a navigation is a
  // classic mobile-nav bug.
  useEffect(() => setSheet(false), [pathname]);

  const links = user
    ? [
        { href: "/dashboard", label: "Learn" },
        { href: "/courses", label: "Browse" },
        { href: "/studio", label: "Studio" },
      ]
    : [{ href: "/courses", label: "Browse" }];

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const onSearch = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = new FormData(e.currentTarget).get("q");
    router.push(q ? `/courses?q=${encodeURIComponent(String(q))}` : "/courses");
  };

  return (
    <>
      <div ref={sentinel} aria-hidden="true" style={{ height: 1 }} />
      <header className="masthead" data-scrolled={scrolled}>
        <Link href={user ? "/dashboard" : "/"} className="brand">
          <BrandMark className="brand-mark" />
          AgentTutor
        </Link>

        <nav className="nav" aria-label="Main">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link" data-active={isActive(l.href)}>
              {l.label}
            </Link>
          ))}
        </nav>

        {showSearch && (
          <form className="nav-search masthead-desktop-only" role="search" onSubmit={onSearch}>
            <MagnifyingGlassIcon size={15} />
            <label htmlFor="masthead-q" className="sr-only">
              Search courses
            </label>
            <input
              id="masthead-q"
              name="q"
              className="input"
              type="search"
              placeholder="Search courses"
              defaultValue=""
            />
          </form>
        )}

        <span className="spacer" />

        {user ? (
          <div className="row masthead-desktop-only" style={{ gap: 4 }}>
            <NoticeMenu notices={notices} />
            <ThemeToggle />
            <AccountMenu user={user} />
          </div>
        ) : (
          <div className="row masthead-desktop-only" style={{ gap: 4 }}>
            <ThemeToggle />
            <Link href="/login" className="btn btn-quiet btn-sm">
              Sign in
            </Link>
            <Link href="/login?mode=signup" className="btn btn-primary btn-sm">
              Get started
            </Link>
          </div>
        )}

        <button
          type="button"
          className="btn btn-quiet btn-icon btn-sm masthead-mobile-only"
          aria-expanded={sheet}
          aria-label={sheet ? "Close menu" : "Open menu"}
          onClick={() => setSheet((s) => !s)}
        >
          {sheet ? <XIcon size={18} /> : <ListIcon size={18} />}
        </button>
      </header>

      {sheet && <MobileSheet user={user} links={links} isActive={isActive} onClose={() => setSheet(false)} />}
    </>
  );
}

/* -- Notices ------------------------------------------------------------- */

function NoticeMenu({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState<number>(() => Date.now());
  const wrap = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(wrap, open, close);

  // Read state is per browser on purpose. The server cannot honestly know
  // whether a person looked at a menu, and a `seen_at` column would be schema
  // churn in service of a badge.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      if (raw) setSeenAt(Number(raw) || 0);
      else setSeenAt(0);
    } catch {
      setSeenAt(0);
    }
  }, []);

  const markSeen = () => {
    const now = Date.now();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* nothing worth failing over */
    }
  };

  const unread = notices.filter((n) => n.kind !== "building" && Date.parse(n.at) > seenAt).length;

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className="btn btn-quiet btn-icon btn-sm bell"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        onClick={() => {
          setOpen((o) => !o);
          if (!open) markSeen();
        }}
      >
        <BellIcon size={17} />
        {unread > 0 && (
          <span className="bell-count" aria-hidden="true">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="menu menu-wide" role="dialog" aria-label="Notifications">
          <div className="menu-head">Course builds</div>
          {notices.length === 0 ? (
            <p className="menu-note">
              Nothing yet. When a course finishes building, it shows up here.
            </p>
          ) : (
            notices.map((n) => <NoticeRow key={n.id} notice={n} />)
          )}
        </div>
      )}
    </div>
  );
}

function NoticeRow({ notice }: { notice: Notice }) {
  const href =
    notice.kind === "ready" && notice.published
      ? `/courses/${notice.courseSlug}`
      : `/studio/${notice.courseId}`;

  const icon =
    notice.kind === "ready" ? (
      <CheckCircleIcon size={16} weight="fill" style={{ color: "var(--accent)" }} />
    ) : notice.kind === "failed" ? (
      <WarningCircleIcon size={16} weight="fill" style={{ color: "var(--danger)" }} />
    ) : (
      <CircleNotchIcon size={16} style={{ color: "var(--ink-3)" }} />
    );

  const line =
    notice.kind === "ready"
      ? `Ready to teach${notice.version ? `, v${notice.version}` : ""}`
      : notice.kind === "failed"
        ? "Build failed. Open Studio to see why."
        : "Building now";

  return (
    <Link href={href} className="notif">
      <span className="row" style={{ gap: 8 }}>
        {icon}
        <span className="notif-title truncate">{notice.courseName}</span>
      </span>
      <span className="notif-body">{line}</span>
      <span className="nano faint">{relativeTime(notice.at)}</span>
    </Link>
  );
}

/* -- Account ------------------------------------------------------------- */

function AccountMenu({ user }: { user: MastheadUser }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(wrap, open, close);

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className="btn btn-quiet btn-icon btn-sm"
        aria-expanded={open}
        aria-label="Account"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar" aria-hidden="true">
          {initials(user.name || user.email)}
        </span>
      </button>

      {open && (
        <div className="menu" role="menu">
          <div style={{ padding: "8px 12px 10px" }}>
            <div className="small strong truncate">{user.name}</div>
            <div className="micro faint truncate">{user.email}</div>
          </div>
          <div className="menu-sep" />
          <Link href="/studio/new" className="menu-item" role="menuitem">
            <PlusIcon size={16} />
            Create a course
          </Link>
          <Link href="/settings" className="menu-item" role="menuitem">
            <GearSixIcon size={16} />
            Settings
          </Link>
          <div className="menu-sep" />
          <form action={signOut}>
            <button type="submit" className="menu-item" role="menuitem">
              <SignOutIcon size={16} />
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* -- Mobile sheet -------------------------------------------------------- */

function MobileSheet({
  user,
  links,
  isActive,
  onClose,
}: {
  user: MastheadUser | null;
  links: { href: string; label: string }[];
  isActive: (href: string) => boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, onClose);

  return (
    <>
      <div className="sheet-backdrop" aria-hidden="true" />
      <div className="sheet" ref={ref} role="dialog" aria-modal="true" aria-label="Menu">
        <div className="sheet-grab" aria-hidden="true" />
        <nav className="stack-2" aria-label="Main">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="menu-item"
              style={{ fontSize: "var(--fs-body-l)", padding: "12px" }}
              data-active={isActive(l.href)}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="menu-sep" />

        {user ? (
          <div className="stack-3">
            <Link href="/studio/new" className="btn btn-primary btn-block">
              <PlusIcon size={16} weight="bold" />
              Create a course
            </Link>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="small faint truncate">{user.email}</span>
              <ThemeToggle />
            </div>
            <form action={signOut}>
              <button type="submit" className="btn btn-block">
                <SignOutIcon size={16} />
                Sign out
              </button>
            </form>
          </div>
        ) : (
          <div className="stack-3">
            <Link href="/login?mode=signup" className="btn btn-primary btn-block">
              Get started
            </Link>
            <Link href="/login" className="btn btn-block">
              Sign in
            </Link>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <ThemeToggle />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
