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

export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  if (!orgId) return NextResponse.json({ error: "Missing orgId" }, { status: 400 });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-ShipGuard-Internal-Token": internalToken(),
    "x-shipguard-user-id": stableUserId("github", session.githubId),
  };

  const params = new URLSearchParams();
  const limit = searchParams.get("limit") ?? "50";
  params.set("limit", limit);
  const cursor = searchParams.get("cursor");
  if (cursor) params.set("cursor", cursor);

  try {
    const res = await fetch(`${apiBaseUrl()}/api/v1/orgs/${orgId}/agent-tasks?${params.toString()}`, {
      headers,
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { taskId?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { taskId, action } = body;
  if (!taskId || !["approve", "reject", "draft-pr"].includes(action ?? "")) {
    return NextResponse.json({ error: "Invalid request: taskId and action (approve|reject|draft-pr) required" }, { status: 400 });
  }

  // draft-pr has a different URL pattern
  const apiPath = action === "draft-pr"
    ? `${apiBaseUrl()}/api/v1/agent-tasks/${taskId}/draft-pr`
    : `${apiBaseUrl()}/api/v1/agent-tasks/${taskId}/${action}`;

  try {
    const res = await fetch(apiPath, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-ShipGuard-Internal-Token": internalToken(),
        "x-shipguard-user-id": stableUserId("github", session.githubId),
      },
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
