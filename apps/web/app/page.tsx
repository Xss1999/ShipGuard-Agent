const installUrl =
  process.env.NEXT_PUBLIC_GITHUB_APP_INSTALL_URL ??
  "https://github.com/apps/ShipGuard-Agent/installations/new";

export default function HomePage() {
  return (
    <main className="shell">
      <section className="topbar" aria-label="ShipGuard overview">
        <div>
          <p className="eyebrow">GitHub PR Trust Reviewer</p>
          <h1>ShipGuard Agent</h1>
          <p className="muted">Automated code review with AI-powered security analysis</p>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <a className="primaryAction" href={installUrl}>
            Install GitHub App
          </a>
          <a className="secondaryAction" href="/dashboard">
            Dashboard
          </a>
        </div>
      </section>

      <section className="statusGrid" aria-label="Features">
        <article>
          <span className="statusDot ready" />
          <h2>PR Analysis</h2>
          <p>Automatic security and quality analysis on every pull request via GitHub Checks.</p>
        </article>
        <article>
          <span className="statusDot ready" />
          <h2>Agent Patches</h2>
          <p>AI-generated patch suggestions for findings, verified in an isolated sandbox.</p>
        </article>
        <article>
          <span className="statusDot ready" />
          <h2>Rules & Memory</h2>
          <p>Custom rules engine and team memory for consistent code review standards.</p>
        </article>
      </section>

      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div className="opsPanelHeader">
          <h2>Quick Start</h2>
        </div>
        <div style={{ padding: 16 }}>
          <ol style={{ paddingLeft: 20, lineHeight: 2 }}>
            <li><strong>Install the GitHub App</strong> — Click &quot;Install GitHub App&quot; above and select repositories</li>
            <li><strong>Open a Pull Request</strong> — ShipGuard automatically analyzes every new PR</li>
            <li><strong>Review the Report</strong> — Check the GitHub Check and detailed report in Dashboard</li>
          </ol>
        </div>
      </section>
    </main>
  );
}

