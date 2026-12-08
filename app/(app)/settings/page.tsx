import Link from "next/link";
import type { Metadata } from "next";
import { and, count, eq } from "drizzle-orm";
import {
  ArrowRightIcon,
  BookOpenTextIcon,
  CompassIcon,
  PencilRulerIcon,
  SealCheckIcon,
  SignOutIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courses, enrollments, progress } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import { personTone } from "@/lib/ui/course-theme";
import { Avatar } from "@/components/ui/bits";
import { CourseArt } from "@/components/ui/course-art";
import { ThemePicker } from "@/components/ui/theme-toggle";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const name = user.name || user.email;

  const [[enrolledRow], [createdRow], rows] = await Promise.all([
    db
      .select({ n: count() })
      .from(enrollments)
      .where(and(eq(enrollments.learnerId, user.id), eq(enrollments.status, "active"))),
    db.select({ n: count() }).from(courses).where(eq(courses.creatorId, user.id)),
    db.select({ done: progress.completedLessons }).from(progress).where(eq(progress.learnerId, user.id)),
  ]);
  const lessonsDone = rows.reduce((n, r) => n + (r.done?.length ?? 0), 0);

  const stats = [
    { icon: BookOpenTextIcon, value: Number(enrolledRow?.n ?? 0), label: "Courses enrolled" },
    { icon: SealCheckIcon, value: lessonsDone, label: "Lessons completed" },
    { icon: PencilRulerIcon, value: Number(createdRow?.n ?? 0), label: "Courses built" },
  ];

  return (
    <div className="pg st-page">
      <header className="pg-head ui-rise">
        <div>
          <h1 className="pg-title">Settings</h1>
          <p className="pg-sub">Your account, and how the app looks in this browser.</p>
        </div>
      </header>

      <section className={`st-profile tone-${personTone(name)} ui-rise`} aria-label="Profile">
        <CourseArt shape="clover" className="st-profile-art" />
        <Avatar name={name} size={72} className="st-avatar" />
        <div className="st-profile-text">
          <h2>{name}</h2>
          <p>{user.email}</p>
        </div>
        <span className="ui-badge lg st-role">{user.role === "learner" ? "Learner" : "Learner · Creator"}</span>
      </section>

      <ul className="st-stats ui-stagger" aria-label="Your numbers">
        {stats.map(({ icon: Icon, value, label }) => (
          <li key={label}>
            <Icon size={20} weight="fill" />
            <b>{value}</b>
            <span>{label}</span>
          </li>
        ))}
      </ul>

      <section className="st-card" aria-labelledby="st-h-look">
        <div className="st-card-head">
          <h2 id="st-h-look">Appearance</h2>
          <p>Kept in this browser. The lesson player, figures and code editor follow it too.</p>
        </div>
        <ThemePicker />
      </section>

      <section className="st-card" aria-labelledby="st-h-courses">
        <div className="st-card-head">
          <h2 id="st-h-courses">Your courses</h2>
          <p>Courses you build join the catalogue when they finish. Unpublish any of them from Studio without losing the work.</p>
        </div>
        <div className="st-links">
          <Link href="/studio" className="st-link tone-lav">
            <PencilRulerIcon size={18} />
            <span>
              <b>Open Studio</b>
              <small>Sources, curriculum, reviews and publishing</small>
            </span>
            <ArrowRightIcon size={15} />
          </Link>
          <Link href="/courses" className="st-link tone-sky">
            <CompassIcon size={18} />
            <span>
              <b>Explore</b>
              <small>Everything published here</small>
            </span>
            <ArrowRightIcon size={15} />
          </Link>
        </div>
      </section>

      <section className="st-card st-session" aria-labelledby="st-h-session">
        <div className="st-card-head">
          <h2 id="st-h-session">Session</h2>
          <p>Signing out ends this browser&apos;s session. Your progress stays with your account.</p>
        </div>
        <form action={signOut}>
          <button type="submit" className="ui-btn danger">
            <SignOutIcon size={16} /> Sign out
          </button>
        </form>
      </section>
    </div>
  );
}
