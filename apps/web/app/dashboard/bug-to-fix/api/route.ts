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

function internalHeaders(): Record<string, string> {
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  return { "X-ShipGuard-Internal-Token": token };
}

/** Bug-to-Fix API 代理 — 复用 Agent Tasks 端点，按 task_type=bug_to_fix 过滤 */
export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  const cursor = searchParams.get("cursor");
  const limit = searchParams.get("limit");

  if (!orgId) {
    return NextResponse.json({ error: "缺少 orgId" }, { status: 400 });
  }

  const baseUrl =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";

  const headers: Record<string, string> = {
    ...internalHeaders(),
    "x-shipguard-user-id": stableUserId("github", session.githubId)
  };

  try {
    const params = new URLSearchParams();
    if (cursor) params.set("cursor", cursor);
    if (limit) params.set("limit", limit);
    const qs = params.toString();

    const res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/agent-tasks${qs ? `?${qs}` : ""}`, {
      method: "GET",
      headers,
      cache: "no-store"
    });

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "内部错误";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
