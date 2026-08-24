/** Matches the shape of the player rather than showing a spinner. */
export default function Loading() {
  return (
    <div className="session" aria-busy="true" aria-label="Opening your session">
      <div className="session-bar">
        <span className="skeleton" style={{ width: 26, height: 26, borderRadius: 6 }} />
        <span className="skeleton skeleton-line" style={{ width: 170 }} />
        <span className="spacer" />
        <span className="skeleton skeleton-line" style={{ width: 90 }} />
      </div>

      <div className="session-body">
        <aside className="pane pane-scroll" style={{ flex: "0 0 262px" }}>
          <div className="rail stack-3">
            {[70, 92, 84, 60, 88, 76, 94, 66].map((w, i) => (
              <span key={i} className="skeleton skeleton-line" style={{ width: `${w}%` }} />
            ))}
          </div>
        </aside>
        <div className="resizer" />

        <main className="pane pane-scroll reader" style={{ flex: "1 1 0" }}>
          <div className="reader-inner stack-4">
            <span className="skeleton skeleton-line" style={{ width: 160, height: 9 }} />
            <span className="skeleton" style={{ width: "72%", height: 36 }} />
            <span className="skeleton" style={{ width: "100%", height: 84 }} />
            <div className="stack-2" style={{ marginTop: "var(--s4)" }}>
              {[96, 90, 94, 72, 86, 62, 91].map((w, i) => (
                <span key={i} className="skeleton skeleton-line" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </main>

        <div className="resizer" />
        <section className="pane tutor" style={{ flex: "0 0 400px" }}>
          <div className="tutor-head">
            <span className="status status-idle">Opening</span>
            <span className="tutor-name">Tutor</span>
          </div>
          <div className="tutor-log">
            <span className="skeleton skeleton-line" style={{ width: "80%" }} />
            <span className="skeleton skeleton-line" style={{ width: "55%" }} />
          </div>
        </section>
      </div>
    </div>
  );
}
