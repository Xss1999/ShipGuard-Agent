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

export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");

  const baseUrl =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";

  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-ShipGuard-Internal-Token": token,
    "x-shipguard-user-id": stableUserId("github", session.githubId)
  };

  const bodyText = await request.text();

  try {
    let res: Response;
    if (action === "add") {
      const orgId = searchParams.get("orgId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/members`, { method: "POST", headers, body: bodyText });
    } else if (action === "updateRole") {
      const orgId = searchParams.get("orgId");
      const memberId = searchParams.get("memberId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/members/${memberId}`, { method: "PATCH", headers, body: bodyText });
    } else if (action === "remove") {
      const orgId = searchParams.get("orgId");
      const memberId = searchParams.get("memberId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/members/${memberId}`, { method: "DELETE", headers });
    } else {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
