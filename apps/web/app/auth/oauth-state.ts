import { createHash, randomBytes } from "node:crypto";

export const OAUTH_STATE_COOKIE = "shipguard_oauth_state";
export const OAUTH_VERIFIER_COOKIE = "shipguard_oauth_verifier";
export const OAUTH_RETURN_TO_COOKIE = "shipguard_oauth_return_to";

export function randomOauthValue(): string {
  return randomBytes(32).toString("base64url");
}

export async function codeChallenge(codeVerifier: string): Promise<string> {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export async function buildGitHubAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}): Promise<URL> {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", await codeChallenge(input.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url;
}

export function isSafeReturnTo(value: string | null): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\n") &&
    !value.includes("\r")
  );
}

export function safeReturnTo(value: string | null): string {
  return isSafeReturnTo(value) ? value : "/";
}

export function publicWebBaseUrl(
  configuredBaseUrl: string | undefined,
  requestOrigin: string
): string {
  return (configuredBaseUrl ?? requestOrigin).replace(/\/+$/, "");
}

export function buildPublicWebUrl(
  path: string,
  configuredBaseUrl: string | undefined,
  requestOrigin: string
): URL {
  return new URL(path, publicWebBaseUrl(configuredBaseUrl, requestOrigin));
}
