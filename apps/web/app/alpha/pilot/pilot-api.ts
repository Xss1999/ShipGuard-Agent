import type { PilotPrItemDto, PilotSummaryDto } from "@shipguard/shared";

interface ApiResponse<T> {
  data: T;
}

export interface PilotPrsResponseDto {
  window_hours: number;
  items: PilotPrItemDto[];
}

export async function fetchPilotPullRequests(
  windowHours = 168
): Promise<PilotPrsResponseDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/ops/pilot-prs?window_hours=${encodeURIComponent(
      String(windowHours)
    )}`,
    internalRequestInit()
  );
  return readApiResponse<PilotPrsResponseDto>(response);
}

export async function fetchPilotSummary(
  windowHours = 168
): Promise<PilotSummaryDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/ops/pilot-summary?window_hours=${encodeURIComponent(
      String(windowHours)
    )}`,
    internalRequestInit()
  );
  return readApiResponse<PilotSummaryDto>(response);
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as
    | ApiResponse<T>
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

function internalRequestInit(): RequestInit {
  return {
    headers: {
      "X-ShipGuard-Internal-Token": internalApiToken()
    },
    cache: "no-store"
  };
}

function internalApiToken(): string {
  const configured = process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  if (configured && configured.trim() !== "") {
    return configured;
  }
  return process.env.NODE_ENV === "production" ? "" : "test_internal_token";
}
