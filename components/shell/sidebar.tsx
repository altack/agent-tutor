"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BellIcon,
  CompassIcon,
  GearSixIcon,
  HouseIcon,
  ListIcon,
  PlusCircleIcon,
  QuestionIcon,
  SignInIcon,
  SignOutIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { Notice } from "@/lib/notifications";
import type { AudioActivity } from "@/lib/course/audio-status";
import { AudioActivityCard } from "./audio-activity";
import { signOut } from "@/app/actions/auth";
import { Avatar, relativeTime } from "@/components/ui/bits";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useDismiss } from "@/components/ui/use-dismiss";

const SEEN_KEY = "agent-tutor:notices-seen";

const NAV = [
  { href: "/dashboard", label: "Home", icon: HouseIcon, match: ["/dashboard"] },
  { href: "/courses", label: "Explore", icon: CompassIcon, match: ["/courses"] },
  { href: "/create", label: "Create", icon: PlusCircleIcon, match: ["/create", "/build", "/goal"] },
  { href: "/settings", label: "Settings", icon: GearSixIcon, match: ["/settings"] },
];

/** A visitor sees only what they can open without an account. */
const PUBLIC_NAV = [
  { href: "/", label: "Home", icon: HouseIcon, match: [] as string[] },
  { href: "/courses", label: "Explore", icon: CompassIcon, match: ["/courses"] },
  { href: "/how-it-works", label: "How it works", icon: QuestionIcon, match: ["/how-it-works"] },
];

interface SidebarUser {
  name: string;
  email: string;
  role: string;
}

export function Sidebar({
  user,
  notices,
  activity,
}: {
  user: SidebarUser | null;
  notices: Notice[];
  activity: AudioActivity[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // A route change closes the mobile drawer.
  useEffect(() => setOpen(false), [pathname]);

  const active = (match: string[]) => match.some((m) => pathname === m || pathname.startsWith(`${m}/`));

  return (
    <>
      <div className="side-bar-mobile">
        <Link href={user ? "/dashboard" : "/"} className="side-brand" aria-label="AgentTutor home">
          <BrandMark />
        </Link>
        <button
          type="button"
          className="ui-icon-btn plain"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <XIcon size={20} /> : <ListIcon size={20} />}
        </button>
      </div>

      <aside className="side" data-open={open || undefined} aria-label="Main">
        <Link href={user ? "/dashboard" : "/"} className="side-brand side-brand-desktop" aria-label="AgentTutor home">
          <BrandMark />
        </Link>

        {user ? (
          <Link href="/settings" className="side-profile">
            <Avatar name={user.name} size={68} />
            <span className="side-name">{user.name}</span>
            <span className="side-role">{user.role === "learner" ? "Learner" : "Learner · Creator"}</span>
          </Link>
        ) : (
          <div className="side-guest">
            <p className="side-guest-title">Learn from your own docs</p>
            <p className="side-guest-body">Drop in your docs. Get a course and a tutor.</p>
            <Link href="/login?mode=signup" className="ui-btn primary sm block">
              Sign up free
            </Link>
          </div>
        )}

        <nav className="side-nav">
          {(user ? NAV : PUBLIC_NAV).map(({ href, label, icon: Icon, match }) => {
            const on = active(match);
            return (
              <Link key={href} href={href} className="side-link" aria-current={on ? "page" : undefined}>
                <Icon size={18} weight={on ? "fill" : "regular"} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="side-foot">
          {user ? <AudioActivityCard initial={activity} /> : null}
          {user ? <Updates notices={notices} /> : null}
          <ThemeToggle variant="row" />
          {user ? (
            <form action={signOut}>
              <button type="submit" className="side-link">
                <SignOutIcon size={18} />
                <span>Sign out</span>
              </button>
            </form>
          ) : (
            <Link href="/login" className="side-link">
              <SignInIcon size={18} />
              <span>Sign in</span>
            </Link>
          )}
        </div>
      </aside>
      {open ? <button type="button" className="side-scrim" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
    </>
  );
}

/** Build updates: ready, failed, still building. Opening marks them seen. */
function Updates({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => Date.now());
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(wrap, open, close);

  // The sidebar scrolls, and a scroll box clips whatever pokes out of it: a
  // menu placed beside it was opened but never seen. It is fixed to the
  // window instead, level with the button. The phone drawer keeps it inside.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = button.current;
      const side = b?.closest(".side");
      if (!b || !side || window.matchMedia("(max-width: 900px)").matches) return setAt(null);
      setAt({
        left: side.getBoundingClientRect().right + 10,
        bottom: Math.max(12, window.innerHeight - b.getBoundingClientRect().bottom),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    try {
      setSeenAt(Number(localStorage.getItem(SEEN_KEY)) || 0);
    } catch {
      setSeenAt(0);
    }
  }, []);

  const unread = notices.filter((n) => n.kind !== "building" && new Date(n.at).getTime() > seenAt).length;

  const toggle = () => {
    setOpen((v) => !v);
    const now = Date.now();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* nothing worth failing over */
    }
  };

  return (
    <div className="side-updates" ref={wrap}>
      <button ref={button} type="button" className="side-link" aria-expanded={open} onClick={toggle}>
        <BellIcon size={18} />
        <span>Updates</span>
        {unread > 0 ? <span className="side-count">{unread}</span> : null}
      </button>
      {open ? (
        <div
          className="ui-menu side-updates-menu"
          role="dialog"
          aria-label="Updates"
          style={at ? { position: "fixed", left: at.left, bottom: at.bottom } : undefined}
        >
          <p className="side-updates-title">Updates</p>
          {notices.length === 0 ? (
            <p className="side-updates-empty">Nothing yet. Builds you start show up here.</p>
          ) : (
            notices.map((n) => (
              <Link
                key={n.id}
                href={
                  n.job === "narrate"
                    ? `/courses/${n.courseSlug}?tab=audio`
                    : n.kind === "ready"
                      ? `/courses/${n.courseSlug}`
                      : `/build/${n.courseId}`
                }
                className="ui-menu-item side-update"
                onClick={close}
              >
                <span className={`ui-badge dot ${n.kind === "ready" ? "ok" : n.kind === "failed" ? "bad" : "warn"}`}>
                  {n.job === "narrate"
                    ? n.kind === "ready"
                      ? "Audio"
                      : "Audio failed"
                    : n.kind === "ready"
                      ? "Ready"
                      : n.kind === "failed"
                        ? "Failed"
                        : "Building"}
                </span>
                <span className="side-update-text">
                  <span>{n.courseName}</span>
                  <small>
                    {n.detail ? `${n.detail} · ` : ""}
                    {relativeTime(n.at)}
                  </small>
                </span>
              </Link>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
