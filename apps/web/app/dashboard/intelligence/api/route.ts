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

/** 情报仪表盘 API 代理 —— 所有端点均为 GET，路由到 /api/v1/orgs/${orgId}/intelligence/${endpoint} */
export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  const endpoint = searchParams.get("endpoint");

  if (!orgId || !endpoint) {
    return NextResponse.json({ error: "Missing orgId or endpoint" }, { status: 400 });
  }

  const baseUrl =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";

  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  const headers: Record<string, string> = {
    "X-ShipGuard-Internal-Token": token,
    "x-shipguard-user-id": stableUserId("github", session.githubId)
  };

  try {
    const res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/intelligence/${endpoint}`, {
      method: "GET",
      headers,
      cache: "no-store"
    });

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
