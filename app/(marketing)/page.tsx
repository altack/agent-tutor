import Link from "next/link";

export default function LandingPage() {
  return (
    <>
      <h1 style={{ fontSize: 40, lineHeight: 1.15, margin: "12px 0 16px", letterSpacing: "-0.02em" }}>
        Lessons are programs the agent writes,
        <br />
        not documents it retrieves.
      </h1>
      <p className="muted" style={{ fontSize: 18, maxWidth: 640 }}>
        Bring your sources — docs, PDFs, a repo, a URL. Claude builds the course,
        then teaches it: one concept at a time, code first, adapting to what the
        learner actually does.
      </p>

      <div style={{ display: "flex", gap: 10, margin: "28px 0 48px" }}>
        <Link href="/courses" className="button">
          Browse courses
        </Link>
        <Link href="/studio" className="button">
          Build a course
        </Link>
      </div>

      <div className="grid">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Plasticity</h3>
          <p className="muted small">
            When a learner misreads a concept, the tutor builds a widget for that
            learner, at that moment, showing exactly the dependency they got
            wrong — then watches how they use it.
          </p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Pinned snapshots</h3>
          <p className="muted small">
            A course you start on v1.0.0 stays on v1.0.0 for the session. No
            content shifting under your feet mid-lesson.
          </p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Real execution</h3>
          <p className="muted small">
            Exercises run in a hardware-isolated microVM with no network egress —
            one warm box per session, so a submission costs milliseconds.
          </p>
        </div>
      </div>
    </>
  );
}
