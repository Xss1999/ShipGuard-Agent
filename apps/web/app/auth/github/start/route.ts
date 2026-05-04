import { NextRequest, NextResponse } from "next/server";
import {
  buildGitHubAuthorizeUrl,
  OAUTH_RETURN_TO_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  randomOauthValue,
  safeReturnTo
} from "../../oauth-state";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json(
      { error: "GitHub OAuth is not configured" },
      { status: 500 }
    );
  }

  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("return_to"));
  const state = randomOauthValue();
  const codeVerifier = randomOauthValue();
  const redirectUri = `${webBaseUrl(request)}/auth/github/callback`;
  const authorizeUrl = await buildGitHubAuthorizeUrl({
    clientId,
    redirectUri,
    state,
    codeVerifier
  });

  const response = NextResponse.redirect(authorizeUrl);
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600
  };
  response.cookies.set(OAUTH_STATE_COOKIE, state, cookieOptions);
  response.cookies.set(OAUTH_VERIFIER_COOKIE, codeVerifier, cookieOptions);
  response.cookies.set(OAUTH_RETURN_TO_COOKIE, returnTo, cookieOptions);
  return response;
}

function webBaseUrl(request: NextRequest): string {
  return (
    process.env.SHIPGUARD_PUBLIC_WEB_BASE_URL ?? request.nextUrl.origin
  ).replace(/\/+$/, "");
}
