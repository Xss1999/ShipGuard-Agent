import { NextRequest, NextResponse } from "next/server";
import { currentSession } from "../../../../auth/server-session";

function stableUserId(provider: string, providerUserId: string | number): string {
  const normalized = String(providerUserId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `user_${provider}_${normalized || "unknown"}`;
}

function internalHeaders(): Record<string, string> {
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  return { "X-ShipGuard-Internal-Token": token };
}

export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");
  const orgId = searchParams.get("orgId");

  if (!orgId) return NextResponse.json({ error: "缺少 orgId" }, { status: 400 });
  if (!action) return NextResponse.json({ error: "缺少 action" }, { status: 400 });

  const baseUrl =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...internalHeaders(),
    "x-shipguard-user-id": stableUserId("github", session.githubId)
  };

  try {
    let res: Response;

    switch (action) {
      case "metrics":
        res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/analytics/metrics`, {
          method: "GET",
          headers,
          cache: "no-store"
        });
        break;
      case "bottlenecks":
        res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/analytics/bottlenecks`, {
          method: "GET",
          headers,
          cache: "no-store"
        });
        break;
      case "recommendations":
        res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/analytics/recommendations`, {
          method: "GET",
          headers,
          cache: "no-store"
        });
        break;
      case "trends":
        res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/analytics/trends`, {
          method: "GET",
          headers,
          cache: "no-store"
        });
        break;
      case "weeklyReport":
        res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/analytics/weekly-report`, {
          method: "GET",
          headers,
          cache: "no-store"
        });
        break;
      default:
        return NextResponse.json({ error: "无效的 action" }, { status: 400 });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "内部错误";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
