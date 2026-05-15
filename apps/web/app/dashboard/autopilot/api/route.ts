import { NextRequest, NextResponse } from "next/server";
import { currentSession } from "../../../auth/server-session";

/* 生成稳定的内部用户标识 */
function stableUserId(provider: string, providerUserId: string | number): string {
  const normalized = String(providerUserId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `user_${provider}_${normalized || "unknown"}`;
}

/* 内部 API 认证头 */
function internalHeaders(): Record<string, string> {
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  return { "X-ShipGuard-Internal-Token": token };
}

/* 获取后端基础 URL */
function apiBaseUrl(): string {
  return (
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
}

/* GET 请求：读取自动驾驶相关数据 */
export async function GET(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");
  const orgId = searchParams.get("orgId");
  if (!orgId) return NextResponse.json({ error: "缺少 orgId" }, { status: 400 });

  const baseUrl = apiBaseUrl();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...internalHeaders(),
    "x-shipguard-user-id": stableUserId("github", session.githubId)
  };

  try {
    let res: Response;

    /* 环境列表 */
    if (action === "environments") {
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/environments`, {
        method: "GET",
        headers,
        cache: "no-store"
      });
    }
    /* 回滚事件列表 */
    else if (action === "rollbacks") {
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/rollbacks?limit=10`, {
        method: "GET",
        headers,
        cache: "no-store"
      });
    }
    /* 推进历史 */
    else if (action === "promotions") {
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/autopilot/promotions?limit=10`, {
        method: "GET",
        headers,
        cache: "no-store"
      });
    }
    /* 交付工作流列表 */
    else if (action === "workflows") {
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/delivery-workflows?limit=10`, {
        method: "GET",
        headers,
        cache: "no-store"
      });
    }
    else {
      return NextResponse.json({ error: "无效的 action" }, { status: 400 });
    }

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "内部错误";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
