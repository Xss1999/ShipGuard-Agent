export default function AnalyticsLoading() {
  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <div className="skeleton skeletonText" style={{ width: 80, height: 14 }} />
          <div className="skeleton skeletonTitle" style={{ width: 160, height: 32, marginTop: 8 }} />
        </div>
      </section>
      <section className="opsMetricGrid" style={{ marginTop: 24 }}>
        {[1, 2, 3, 4].map((i) => (
          <article key={i}>
            <div className="skeleton skeletonText" style={{ width: 90, height: 12 }} />
            <div className="skeleton skeletonText" style={{ width: 50, height: 28, marginTop: 8 }} />
          </article>
        ))}
      </section>
      <section className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <div className="skeleton skeletonText" style={{ width: 120, height: 20 }} />
        </div>
        <div style={{ padding: 24 }}>
          <div className="skeleton skeletonBar" style={{ width: "100%", height: 16, marginBottom: 12 }} />
          <div className="skeleton skeletonBar" style={{ width: "80%", height: 16, marginBottom: 12 }} />
          <div className="skeleton skeletonBar" style={{ width: "60%", height: 16 }} />
        </div>
      </section>
    </main>
  );
}
