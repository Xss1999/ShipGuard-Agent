import type {
  AnalysisJobDetailDto,
  AnalysisReportDto,
  AgentTaskDto,
  AgentTaskType,
  ReportFeedbackDto,
  ReportFeedbackSummaryDto
} from "@shipguard/shared";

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

export interface ReportAccessDecisionDto {
  allowed: boolean;
  permission: string;
  role_name: string;
}

export async function fetchReport(
  reportId: string
): Promise<AnalysisReportDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/reports/${reportId}`,
    internalRequestInit()
  );
  return readApiResponse<AnalysisReportDto>(response);
}

export async function authorizeReportAccess(
  reportId: string,
  githubLogin: string
): Promise<ReportAccessDecisionDto> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/authz/report-access`, {
    ...internalRequestInit(),
    method: "POST",
    headers: {
      ...internalHeaders(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      report_id: reportId,
      github_login: githubLogin
    })
  });
  return readApiResponse<ReportAccessDecisionDto>(response);
}

export async function requestManualRerun(
  pullRequestId: string
): Promise<AnalysisJobDetailDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/pull-requests/${pullRequestId}/analysis-jobs`,
    {
      method: "POST",
      headers: {
        ...internalHeaders(),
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

export async function submitFeedback(
  reportId: string,
  githubLogin: string,
  rating: string,
  comment?: string,
  labels?: string[]
): Promise<ReportFeedbackDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/reports/${reportId}/feedback`,
    {
      method: "POST",
      headers: {
        ...internalHeaders(),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ rating, comment, labels, github_login: githubLogin }),
      cache: "no-store"
    }
  );
  return readApiResponse<ReportFeedbackDto>(response);
}

export async function fetchFeedbackSummary(
  reportId: string
): Promise<ReportFeedbackSummaryDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/reports/${reportId}/feedback-summary`,
    internalRequestInit()
  );
  return readApiResponse<ReportFeedbackSummaryDto>(response);
}

export async function createAgentTask(input: {
  reportId: string;
  taskType: AgentTaskType;
  source: Record<string, unknown>;
  instructions?: string;
}): Promise<AgentTaskDto> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/agent-tasks`, {
    method: "POST",
    headers: {
      ...internalHeaders(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      report_id: input.reportId,
      task_type: input.taskType,
      source: input.source,
      instructions: input.instructions
    }),
    cache: "no-store"
  });
  return readApiResponse<AgentTaskDto>(response);
}

export async function fetchReportAgentTasks(
  reportId: string
): Promise<AgentTaskDto[]> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/reports/${reportId}/agent-tasks`,
    internalRequestInit()
  );
  return readApiResponse<AgentTaskDto[]>(response);
}

export async function approveAgentTask(taskId: string): Promise<AgentTaskDto> {
  return transitionAgentTask(taskId, "approve");
}

export async function rejectAgentTask(taskId: string): Promise<AgentTaskDto> {
  return transitionAgentTask(taskId, "reject");
}

async function transitionAgentTask(
  taskId: string,
  transition: "approve" | "reject"
): Promise<AgentTaskDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/agent-tasks/${taskId}/${transition}`,
    {
      method: "POST",
      headers: internalHeaders(),
      cache: "no-store"
    }
  );
  return readApiResponse<AgentTaskDto>(response);
}

/** 更新报告中指定 finding 的状态（acknowledge/dismiss/fixed） */
export async function updateFindingStatus(
  reportId: string,
  findingIndex: number,
  status: string
): Promise<AnalysisReportDto> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/reports/${reportId}/findings/${findingIndex}/status`,
    {
      method: "PATCH",
      headers: {
        ...internalHeaders(),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ status }),
      cache: "no-store"
    }
  );
  return readApiResponse<AnalysisReportDto>(response);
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

function internalRequestInit(): RequestInit {
  return {
    headers: internalHeaders(),
    cache: "no-store"
  };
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
