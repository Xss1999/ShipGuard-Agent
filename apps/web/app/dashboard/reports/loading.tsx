export default function ReportsLoading() {
  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <div className="skeleton skeletonText" style={{ width: 80, height: 14 }} />
          <div className="skeleton skeletonTitle" style={{ width: 140, height: 32, marginTop: 8 }} />
        </div>
      </section>
      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div className="opsPanelHeader">
          <div className="skeleton skeletonText" style={{ width: 100, height: 20 }} />
          <div className="skeleton skeletonText" style={{ width: 60, height: 14 }} />
        </div>
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <div style={{ display: "flex", gap: 16 }}>
              <div className="skeleton skeletonText" style={{ width: 60, height: 16 }} />
              <div className="skeleton skeletonText" style={{ width: 200, height: 16 }} />
              <div className="skeleton skeletonText" style={{ width: 80, height: 16 }} />
              <div className="skeleton skeletonText" style={{ width: 100, height: 16 }} />
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
