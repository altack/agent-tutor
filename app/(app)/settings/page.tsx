import Link from "next/link";
import type { Metadata } from "next";
import { and, count, eq } from "drizzle-orm";
import { SignOutIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { initials, plural } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();

  const [[enrolledRow], [createdRow]] = await Promise.all([
    db
      .select({ n: count() })
      .from(enrollments)
      .where(and(eq(enrollments.learnerId, user.id), eq(enrollments.status, "active"))),
    db.select({ n: count() }).from(courses).where(eq(courses.creatorId, user.id)),
  ]);

  return (
    <div className="page page-narrow" style={{ paddingBlock: "var(--s7) var(--s9)" }}>
      <h1 className="display-m" style={{ marginBottom: "var(--s6)" }}>
        Settings
      </h1>

      <section className="stack-4" style={{ marginBottom: "var(--s7)" }}>
        <div className="row" style={{ gap: "var(--s4)" }}>
          <span className="avatar avatar-lg" aria-hidden="true">
            {initials(user.name || user.email)}
          </span>
          <div className="stack-2" style={{ minWidth: 0 }}>
            <p className="title-m">{user.name}</p>
            <p className="small faint truncate">{user.email}</p>
          </div>
        </div>

        <dl className="spec">
          <div className="spec-row">
            <dt>Role</dt>
            <dd style={{ textTransform: "capitalize" }}>{user.role}</dd>
          </div>
          <div className="spec-row">
            <dt>Enrolled in</dt>
            <dd>{plural(Number(enrolledRow?.n ?? 0), "course")}</dd>
          </div>
          <div className="spec-row">
            <dt>Created</dt>
            <dd>{plural(Number(createdRow?.n ?? 0), "course")}</dd>
          </div>
        </dl>
      </section>

      <section className="stack-4" style={{ marginBottom: "var(--s7)" }}>
        <h2 className="title-l">Appearance</h2>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="stack-2">
            <p className="small strong">Theme</p>
            <p className="micro faint">
              Follows your system by default. The choice is kept in this browser.
            </p>
          </div>
          <ThemeToggle />
        </div>
      </section>

      <section className="stack-4" style={{ marginBottom: "var(--s7)" }}>
        <h2 className="title-l">Your courses</h2>
        <p className="small dim">
          Courses you build are listed in the catalogue once they finish. You can
          unpublish any of them from Studio without deleting the work.
        </p>
        <Link href="/studio" className="btn" style={{ justifySelf: "start" }}>
          Open Studio
        </Link>
      </section>

      <div className="rule" style={{ marginBlock: "var(--s6)" }} />

      <form action={signOut}>
        <button type="submit" className="btn btn-danger">
          <SignOutIcon size={16} />
          Sign out
        </button>
      </form>
    </div>
  );
}
