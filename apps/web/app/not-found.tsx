import Link from "next/link";

export default function NotFound() {
  return (
    <main className="shell">
      <section className="opsPanel" style={{ marginTop: 32 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <p className="eyebrow">404</p>
          <h1 style={{ marginBottom: 12 }}>Page not found</h1>
          <p className="muted" style={{ maxWidth: 480, margin: "0 auto 24px" }}>
            The page you are looking for does not exist or has been moved.
          </p>
          <Link href="/dashboard" className="primaryAction">
            Back to Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
