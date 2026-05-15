export default function AgentTasksLoading() {
  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <div className="skeleton skeletonText" style={{ width: 80, height: 14 }} />
          <div className="skeleton skeletonTitle" style={{ width: 150, height: 32, marginTop: 8 }} />
        </div>
      </section>
      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div className="opsPanelHeader">
          <div className="skeleton skeletonText" style={{ width: 110, height: 20 }} />
        </div>
        {[1, 2, 3].map((i) => (
          <div key={i} style={{ padding: "16px", borderBottom: "1px solid var(--line)" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <div>
                <div className="skeleton skeletonText" style={{ width: 180, height: 16 }} />
                <div className="skeleton skeletonText" style={{ width: 120, height: 12, marginTop: 8 }} />
              </div>
              <div className="skeleton skeletonText" style={{ width: 80, height: 24 }} />
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
