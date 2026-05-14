import { NextRequest, NextResponse } from "next/server";

/**
 * Enterprise API 代理
 * 将客户端请求透明转发到后端 API，附加内部认证 Token。
 *
 * 用法: GET/POST/PUT/DELETE /dashboard/enterprise/api?path=/api/v1/orgs/:id/...
 * 请求体和查询参数将原样转发。
 */

function apiBaseUrl(): string {
  return (
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
}

function internalToken(): string {
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  if (token?.trim()) return token;
  return process.env.NODE_ENV === "production" ? "" : "test_internal_token";
}

async function proxyRequest(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const targetPath = url.searchParams.get("path");

  if (!targetPath) {
    return NextResponse.json(
      { error: { message: "缺少 path 查询参数" } },
      { status: 400 }
    );
  }

  /* 拼接完整目标 URL */
  const base = apiBaseUrl();
  const fullUrl = `${base}${targetPath.startsWith("/") ? targetPath : "/" + targetPath}`;

  /* 转发请求头 */
  const forwardHeaders: Record<string, string> = {
    "X-ShipGuard-Internal-Token": internalToken(),
    "Content-Type": "application/json"
  };

  /* 保留用户身份头（如果存在） */
  const userId = request.headers.get("x-shipguard-user-id");
  if (userId) forwardHeaders["x-shipguard-user-id"] = userId;

  /* 构建请求体 */
  let body: string | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.text();
  }

  try {
    const res = await fetch(fullUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      cache: "no-store"
    });

    const contentType = res.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");

    if (isJson) {
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": contentType || "text/plain" }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "代理请求失败";
    return NextResponse.json(
      { error: { message } },
      { status: 502 }
    );
  }
}

export async function GET(request: NextRequest) {
  return proxyRequest(request);
}

export async function POST(request: NextRequest) {
  return proxyRequest(request);
}

export async function PUT(request: NextRequest) {
  return proxyRequest(request);
}

export async function DELETE(request: NextRequest) {
  return proxyRequest(request);
}
