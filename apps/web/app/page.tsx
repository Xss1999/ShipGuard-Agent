const installUrl =
  process.env.NEXT_PUBLIC_GITHUB_APP_INSTALL_URL ??
  "https://github.com/apps/YOUR_SHIPGUARD_APP/installations/new";

export default function HomePage() {
  return (
    <main className="shell">
      <section className="topbar" aria-label="ShipGuard overview">
        <div>
          <p className="eyebrow">GitHub PR Trust Reviewer</p>
          <h1>ShipGuard Agent</h1>
        </div>
        <a className="primaryAction" href={installUrl}>
          Connect GitHub
        </a>
      </section>

      <section className="statusGrid" aria-label="Sprint 1 status">
        <article>
          <span className="statusDot ready" />
          <h2>Webhook Ready</h2>
          <p>Signed GitHub installation and pull request events can be received.</p>
        </article>
        <article>
          <span className="statusDot ready" />
          <h2>Repo Sync</h2>
          <p>Organizations, installations, and repositories sync into PostgreSQL.</p>
        </article>
        <article>
          <span className="statusDot pending" />
          <h2>Analysis Queue</h2>
          <p>PR events create queued analysis jobs for the Sprint 2 worker.</p>
        </article>
      </section>
    </main>
  );
}

