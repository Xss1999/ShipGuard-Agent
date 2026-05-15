"use client";

import { useEffect } from "react";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Root error boundary:", error);
  }, [error]);

  return (
    <main className="shell">
      <section className="opsPanel" style={{ marginTop: 32 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <p className="eyebrow">Error</p>
          <h1 style={{ marginBottom: 12 }}>Something went wrong</h1>
          <p className="muted" style={{ maxWidth: 480, margin: "0 auto 24px" }}>
            {error.message || "An unexpected error occurred."}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <button className="primaryAction" onClick={reset}>
              Try again
            </button>
            <a href="/dashboard" className="secondaryAction">
              Back to Dashboard
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
