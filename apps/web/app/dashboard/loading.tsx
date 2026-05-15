export default function DashboardLoading() {
  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <div className="skeleton skeletonText" style={{ width: 80, height: 14 }} />
          <div className="skeleton skeletonTitle" style={{ width: 180, height: 32, marginTop: 8 }} />
          <div className="skeleton skeletonText" style={{ width: 140, height: 14, marginTop: 8 }} />
        </div>
        <div className="skeleton skeletonNav" />
      </section>
      <section className="opsMetricGrid" style={{ marginTop: 24 }}>
        {[1, 2, 3].map((i) => (
          <article key={i}>
            <div className="skeleton skeletonText" style={{ width: 100, height: 12 }} />
            <div className="skeleton skeletonText" style={{ width: 60, height: 24, marginTop: 8 }} />
            <div className="skeleton skeletonText" style={{ width: 80, height: 12, marginTop: 4 }} />
          </article>
        ))}
      </section>
    </main>
  );
}
