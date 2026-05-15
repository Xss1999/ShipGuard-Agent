"use client";

import { useEffect } from "react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard error boundary:", error);
  }, [error]);

  return (
    <main className="shell">
      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div style={{ padding: 32, textAlign: "center" }}>
          <p className="eyebrow">Error</p>
          <h2 style={{ marginBottom: 8 }}>Dashboard Error</h2>
          <p className="muted" style={{ maxWidth: 420, margin: "0 auto 20px" }}>
            {error.message || "Failed to load dashboard data."}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <button className="primaryAction" onClick={reset}>
              Retry
            </button>
            <a href="/dashboard" className="secondaryAction">
              Dashboard Home
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
