import { NextRequest, NextResponse } from "next/server";
import { exchangeGitHubCode, fetchGitHubUser } from "../../github-client";
import { upsertUser } from "../../user-api";
import {
  buildPublicWebUrl,
  OAUTH_RETURN_TO_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  safeReturnTo
} from "../../oauth-state";
import {
  createSignedSession,
  sessionSecret,
  SHIPGUARD_SESSION_COOKIE
} from "../../session";

const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const storedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  const codeVerifier = request.cookies.get(OAUTH_VERIFIER_COOKIE)?.value;
  const returnTo = safeReturnTo(
    request.cookies.get(OAUTH_RETURN_TO_COOKIE)?.value ?? "/"
  );

  if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
    return clearOauthCookies(
      NextResponse.redirect(publicRedirectUrl("/?auth_error=invalid_state", request))
    );
  }

  try {
    const accessToken = await exchangeGitHubCode({
      clientId: requireEnv("GITHUB_CLIENT_ID"),
      clientSecret: requireEnv("GITHUB_CLIENT_SECRET"),
      code,
      redirectUri: publicRedirectUrl("/auth/github/callback", request).href,
      codeVerifier
    });
    const user = await fetchGitHubUser(accessToken);
    await upsertUser({
      provider: "github",
      providerUserId: String(user.id),
      email: user.email ?? `${user.login}@users.noreply.github.com`,
      name: user.name ?? user.login,
      avatarUrl: user.avatar_url
    });
    const response = clearOauthCookies(
      NextResponse.redirect(publicRedirectUrl(returnTo, request))
    );
    response.cookies.set(
      SHIPGUARD_SESSION_COOKIE,
      createSignedSession(
        {
          githubId: user.id,
          login: user.login,
          avatarUrl: user.avatar_url,
          expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString()
        },
        sessionSecret()
      ),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: SESSION_MAX_AGE_SECONDS
      }
    );
    return response;
  } catch {
    return clearOauthCookies(
      NextResponse.redirect(publicRedirectUrl("/?auth_error=github", request))
    );
  }
}

function clearOauthCookies(response: NextResponse): NextResponse {
  for (const name of [
    OAUTH_STATE_COOKIE,
    OAUTH_VERIFIER_COOKIE,
    OAUTH_RETURN_TO_COOKIE
  ]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0
    });
  }
  return response;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function publicRedirectUrl(path: string, request: NextRequest): URL {
  return buildPublicWebUrl(
    path,
    process.env.SHIPGUARD_PUBLIC_WEB_BASE_URL,
    request.nextUrl.origin
  );
}
