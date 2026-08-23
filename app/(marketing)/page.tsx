import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

const PILLARS = [
  {
    icon: "◆",
    title: "It writes the lesson for you",
    body: "Not a video you scrub through. When you misread how computed() re-evaluates, the tutor builds a live widget showing exactly the dependency you got wrong — for you, at that moment.",
  },
  {
    icon: "▮",
    title: "It watches what you do",
    body: "Drag a slider to the boundary case and stop, and the tutor has learned something a chat message would never have told it. The next explanation changes.",
  },
  {
    icon: "▲",
    title: "It runs your code for real",
    body: "Exercises execute in a hardware-isolated microVM with no network. Not a syntax check — the actual test suite, with the actual failure.",
  },
];

export default async function LandingPage() {
  const published = await db.query.courses.findMany({
    where: eq(courses.published, true),
    orderBy: desc(courses.publishedAt),
    limit: 3,
  });

  return (
    <>
      <section className="hero">
        <div className="eyebrow" style={{ marginBottom: 18 }}>
          AI-native learning
        </div>
        <h1>
          Lessons are programs
          <br />
          the agent <span className="grad">writes</span>, not
          <br />
          documents it retrieves.
        </h1>
        <p className="lead">
          Bring your sources — docs, a PDF, a repo, a URL. Claude builds the
          course, then teaches it: one concept at a time, code first, adapting to
          what you actually do.
        </p>
        <div className="row-wrap" style={{ marginTop: 30 }}>
          <Link href="/courses" className="btn btn-lg btn-primary">
            Start learning
          </Link>
          <Link href="/studio" className="btn btn-lg">
            Build a course
          </Link>
        </div>
      </section>

      <div className="divider" />

      <section className="grid" style={{ marginBottom: 56 }}>
        {PILLARS.map((p) => (
          <div className="card card-pad-lg" key={p.title}>
            <div className="feature-icon">{p.icon}</div>
            <h3>{p.title}</h3>
            <p className="small muted" style={{ margin: 0 }}>
              {p.body}
            </p>
          </div>
        ))}
      </section>

      {published.length > 0 && (
        <section>
          <div
            className="row"
            style={{ justifyContent: "space-between", marginBottom: 16 }}
          >
            <h2 style={{ margin: 0 }}>Courses</h2>
            <Link href="/courses" className="small muted">
              Browse all →
            </Link>
          </div>
          <div className="grid">
            {published.map((c) => (
              <Link key={c.id} href={`/courses/${c.slug}`} className="card">
                <h3 style={{ marginBottom: 6 }}>{c.name}</h3>
                <p className="small muted" style={{ marginBottom: 14 }}>
                  {c.description}
                </p>
                <div className="row-wrap">
                  <span className="tag">{c.difficulty}</span>
                  <span className="tag">{c.totalLessons} lessons</span>
                  <span className={c.price === 0 ? "tag tag-ok" : "tag tag-accent"}>
                    {c.price === 0 ? "Free" : `$${(c.price / 100).toFixed(0)}`}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
