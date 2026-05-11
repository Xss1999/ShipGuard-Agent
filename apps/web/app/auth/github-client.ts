export interface GitHubOAuthTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

export interface GitHubUserResponse {
  id: number;
  login: string;
  avatar_url: string | null;
  email: string | null;
  name: string | null;
}

export async function exchangeGitHubCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<string> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier
    }),
    cache: "no-store"
  });
  const body = (await response.json()) as GitHubOAuthTokenResponse;
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description ?? body.error ?? "GitHub OAuth failed");
  }
  return body.access_token;
}

export async function fetchGitHubUser(
  accessToken: string
): Promise<GitHubUserResponse> {
  const response = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${accessToken}`
    },
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error("GitHub user lookup failed");
  }
  const body = (await response.json()) as GitHubUserResponse;
  if (typeof body.id !== "number" || typeof body.login !== "string") {
    throw new Error("GitHub user response was invalid");
  }
  return {
    id: body.id,
    login: body.login,
    avatar_url: body.avatar_url ?? null,
    email: body.email ?? null,
    name: body.name ?? null
  };
}
