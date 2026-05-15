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
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN?.trim() || "test_internal_token";
  return { "X-ShipGuard-Internal-Token": token };
}

function userHeaders(githubLogin: string, githubId?: number): Record<string, string> {
  const userId = githubId != null ? stableUserId("github", githubId) : githubLogin;
  return { ...internalHeaders(), "x-shipguard-user-id": userId };
}

const BASE_URL = (process.env.SHIPGUARD_API_INTERNAL_URL ??
  process.env.SHIPGUARD_API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:3001").replace(/\/+$/, "");

/** 交付图 API 代理 —— GET 根据 action 参数路由到不同的交付图端点，POST 用于 rebuild */
export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  const action = searchParams.get("action");

  if (!orgId || !action) {
    return NextResponse.json({ error: "Missing orgId or action" }, { status: 400 });
  }

  const headers = userHeaders(session.login, session.githubId);
  let url: string;

  try {
    switch (action) {
      case "nodes": {
        const params = new URLSearchParams();
        const type = searchParams.get("type");
        const limit = searchParams.get("limit");
        if (type) params.set("type", type);
        if (limit) params.set("limit", limit);
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/nodes${params.toString() ? `?${params.toString()}` : ""}`;
        break;
      }
      case "node-detail": {
        const nodeId = searchParams.get("nodeId");
        if (!nodeId) return NextResponse.json({ error: "Missing nodeId" }, { status: 400 });
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/nodes/${nodeId}`;
        break;
      }
      case "edges": {
        const edgeParams = new URLSearchParams();
        const etype = searchParams.get("type");
        const nodeId = searchParams.get("node_id");
        const limit = searchParams.get("limit");
        if (etype) edgeParams.set("type", etype);
        if (nodeId) edgeParams.set("node_id", nodeId);
        if (limit) edgeParams.set("limit", limit);
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/edges${edgeParams.toString() ? `?${edgeParams.toString()}` : ""}`;
        break;
      }
      case "impact-analysis": {
        const iaParams = new URLSearchParams();
        const from = searchParams.get("from");
        const direction = searchParams.get("direction");
        const maxDepth = searchParams.get("maxDepth");
        if (!from || !direction) return NextResponse.json({ error: "Missing from or direction" }, { status: 400 });
        iaParams.set("from", from);
        iaParams.set("direction", direction);
        if (maxDepth) iaParams.set("maxDepth", maxDepth);
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/impact-analysis?${iaParams.toString()}`;
        break;
      }
      case "critical-path": {
        const cpParams = new URLSearchParams();
        const from = searchParams.get("from");
        const to = searchParams.get("to");
        if (!from || !to) return NextResponse.json({ error: "Missing from or to" }, { status: 400 });
        cpParams.set("from", from);
        cpParams.set("to", to);
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/critical-path?${cpParams.toString()}`;
        break;
      }
      case "blast-radius": {
        const nodeId = searchParams.get("node_id");
        if (!nodeId) return NextResponse.json({ error: "Missing node_id" }, { status: 400 });
        url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/blast-radius?node_id=${nodeId}`;
        break;
      }
      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }

    const res = await fetch(url, { method: "GET", headers, cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** POST — 仅用于交付图重建 */
export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("orgId");
  const action = searchParams.get("action");

  if (!orgId || action !== "rebuild") {
    return NextResponse.json({ error: "POST only supports action=rebuild" }, { status: 400 });
  }

  const headers = {
    ...userHeaders(session.login, session.githubId),
    "Content-Type": "application/json"
  };

  try {
    const body = await request.json();
    const url = `${BASE_URL}/api/v1/orgs/${orgId}/delivery-graph/rebuild`;
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store"
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
