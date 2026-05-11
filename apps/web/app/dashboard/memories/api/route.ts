import { NextRequest, NextResponse } from "next/server";
import { currentSession } from "../../../auth/server-session";

export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");
  const body = await request.body;

  const baseUrl =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";

  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-ShipGuard-Internal-Token": token,
    "x-shipguard-user-id": session.login
  };

  const bodyText = await new Response(body).text();

  try {
    let res: Response;
    if (action === "create") {
      const orgId = searchParams.get("orgId");
      res = await fetch(`${baseUrl}/api/v1/orgs/${orgId}/memories`, { method: "POST", headers, body: bodyText });
    } else if (action === "update") {
      const memoryId = searchParams.get("memoryId");
      res = await fetch(`${baseUrl}/api/v1/memories/${memoryId}`, { method: "PATCH", headers, body: bodyText });
    } else {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
