export interface UpsertedUserDto {
  id: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  provider: string | null;
  provider_user_id: string | null;
}

export async function upsertUser(input: {
  provider: string;
  providerUserId: string;
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
}): Promise<UpsertedUserDto> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/users/upsert`, {
    method: "POST",
    headers: {
      ...internalHeaders(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      provider: input.provider,
      provider_user_id: input.providerUserId,
      email: input.email,
      name: input.name ?? null,
      avatar_url: input.avatarUrl ?? null
    }),
    cache: "no-store"
  });
  const result = await readApiResponse<UpsertedUserDto>(response);
  return result;
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as
    | { data: T }
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const message =
      body && "error" in body && body.error?.message
        ? body.error.message
        : `ShipGuard API returned ${response.status}`;
    throw new Error(message);
  }

  if (!body || !("data" in body)) {
    throw new Error("ShipGuard API returned an invalid response");
  }

  return body.data;
}

function apiBaseUrl(): string {
  const configured =
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";
  return configured.replace(/\/+$/, "");
}

function internalHeaders(): Record<string, string> {
  return {
    "X-ShipGuard-Internal-Token": internalApiToken()
  };
}

function internalApiToken(): string {
  const configured = process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  if (configured && configured.trim() !== "") {
    return configured;
  }
  return process.env.NODE_ENV === "production" ? "" : "test_internal_token";
}
