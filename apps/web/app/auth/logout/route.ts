import { NextResponse } from "next/server";
import { SHIPGUARD_SESSION_COOKIE } from "../session";

export async function POST(): Promise<NextResponse> {
  const response = NextResponse.redirect(new URL("/", publicWebBaseUrl()));
  response.cookies.set(SHIPGUARD_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0
  });
  return response;
}

function publicWebBaseUrl(): string {
  return (process.env.SHIPGUARD_PUBLIC_WEB_BASE_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
}
