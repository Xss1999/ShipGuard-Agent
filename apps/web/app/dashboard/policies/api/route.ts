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
  const body = action !== "delete" ? await request.json().catch(() => ({})) : {};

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

  try {
    let res: Response;

    if (action === "create") {
      const orgId = searchParams.get("orgId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/policies`, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
      });
    } else if (action === "update") {
      const policyId = searchParams.get("policyId");
      res = await fetch(`${baseUrl}/api/v1/policies/${policyId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(body)
      });
    } else if (action === "delete") {
      const policyId = searchParams.get("policyId");
      res = await fetch(`${baseUrl}/api/v1/policies/${policyId}`, {
        method: "DELETE",
        headers
      });
    } else if (action === "templates") {
      const orgId = searchParams.get("orgId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/policies/templates`, {
        headers
      });
    } else if (action === "fromTemplate") {
      const orgId = searchParams.get("orgId");
      const templateName = searchParams.get("templateName");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/policies/from-template/${templateName}`, {
        method: "POST",
        headers
      });
    } else if (action === "evaluate") {
      const orgId = searchParams.get("orgId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/policies/evaluate`, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
      });
    } else {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "内部错误";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
