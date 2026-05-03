interface ReportPageProps {
  params: Promise<{
    reportId: string;
  }>;
}

export default async function ReportPage({ params }: ReportPageProps) {
  const { reportId } = await params;

  return (
    <main className="shell reportShell">
      <section className="reportHeader">
        <div>
          <p className="eyebrow">Report Detail</p>
          <h1>ShipGuard Review</h1>
          <p className="muted">Report ID: {reportId}</p>
        </div>
        <span className="riskBadge">Pending Analysis</span>
      </section>

      <section className="reportLayout">
        <div className="reportMain">
          <h2>Conclusion</h2>
          <p>
            Full Evidence Pack rendering will be populated when Sprint 3 and
            Sprint 4 report APIs are available.
          </p>

          <h2>Expected Evidence Pack Sections</h2>
          <ul>
            <li>What changed</li>
            <li>Impact scope</li>
            <li>Key findings</li>
            <li>Verified checks and unverified areas</li>
            <li>Recommended actions</li>
          </ul>
        </div>

        <aside className="sidePanel">
          <h2>Analysis Metadata</h2>
          <dl>
            <dt>Schema</dt>
            <dd>Evidence Pack v1</dd>
            <dt>Access</dt>
            <dd>GitHub OAuth + repo membership</dd>
            <dt>Status</dt>
            <dd>Sprint 1 shell</dd>
          </dl>
        </aside>
      </section>
    </main>
  );
}

