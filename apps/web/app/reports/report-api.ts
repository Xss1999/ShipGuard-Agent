import type { AnalysisJobDetailDto, AnalysisReportDto } from "@shipguard/shared";

interface ApiResponse<T> {
  data: T;
  meta?: {
    request_id?: string;
  };
}

export class ReportApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ReportApiError";
  }
}

export async function fetchReport(
  reportId: string
): Promise<AnalysisReportDto> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/reports/${reportId}`, {
    cache: "no-store"
  });
  return readApiResponse<AnalysisReportDto>(response);
}

export async function requestManualRerun(
  pullRequestId: string
): Promise<AnalysisJobDetailDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/pull-requests/${pullRequestId}/analysis-jobs`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        reason: "manual_rerun",
        mode: "full"
      }),
      cache: "no-store"
    }
  );
  return readApiResponse<AnalysisJobDetailDto>(response);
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
    throw new ReportApiError(response.status, message);
  }

  if (!body || !("data" in body)) {
    throw new ReportApiError(502, "ShipGuard API returned an invalid response");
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
