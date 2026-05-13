import { NextRequest, NextResponse } from "next/server";
import { currentSession } from "../../../auth/server-session";

function stableUserId(provider: string, providerUserId: string | number): string {
  const normalized = String(providerUserId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `user_${provider}_${normalized || "unknown"}`;
}

function apiBaseUrl(): string {
  return (
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  );
}

function internalToken(): string {
  return process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
}

function authHeaders(githubId: number): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-ShipGuard-Internal-Token": internalToken(),
    "x-shipguard-user-id": stableUserId("github", githubId),
  };
}

// GET: 代理 releases 列表 + 单个 release + report + rollout-plan
export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  const releaseId = searchParams.get("releaseId");
  const subPath = searchParams.get("sub"); // "report" | "rollout-plan"

  const headers = authHeaders(session.githubId);

  try {
    if (releaseId && subPath) {
      // GET release report or rollout-plan
      const res = await fetch(`${apiBaseUrl()}/api/v1/releases/${releaseId}/${subPath}`, { headers });
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    if (releaseId) {
      // GET single release
      const res = await fetch(`${apiBaseUrl()}/api/v1/releases/${releaseId}`, { headers });
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    if (!orgId) {
      return NextResponse.json({ error: "Missing orgId or releaseId" }, { status: 400 });
    }

    // GET releases list
    const params = new URLSearchParams();
    const limit = searchParams.get("limit") ?? "50";
    params.set("limit", limit);
    const cursor = searchParams.get("cursor");
    if (cursor) params.set("cursor", cursor);
    const repoId = searchParams.get("repository_id");
    if (repoId) params.set("repository_id", repoId);
    const status = searchParams.get("status");
    if (status) params.set("status", status);

    const res = await fetch(`${apiBaseUrl()}/api/v1/orgs/${orgId}/releases?${params.toString()}`, { headers });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// POST: 创建 release 或 触发分析
export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const headers = authHeaders(session.githubId);

  try {
    if (body.action === "create" && body.orgId) {
      const res = await fetch(`${apiBaseUrl()}/api/v1/orgs/${body.orgId}/releases`, {
        method: "POST",
        headers,
        body: JSON.stringify(body.payload)
      });
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    if (body.action === "analyze" && body.releaseId) {
      const res = await fetch(`${apiBaseUrl()}/api/v1/releases/${body.releaseId}/analyze`, {
        method: "POST",
        headers
      });
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
