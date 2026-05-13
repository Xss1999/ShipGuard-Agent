import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Req
} from "@nestjs/common";
import {
  AGENT_TASK_TYPES,
  AgentTaskDto,
  AgentTaskQueuePayload,
  AgentTaskType,
  CreateAgentTaskInput
} from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { GitHubPrService } from "./github-pr.service";
import {
  AgentPatchRecord,
  AgentTaskRecord,
  SandboxRunRecord,
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { AGENT_TASK_QUEUE, AgentTaskQueue } from "./queues/agent-task-queue.port";

@Controller()
export class AgentTasksController {
  private readonly logger = new Logger(AgentTasksController.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject(AGENT_TASK_QUEUE) private readonly queue: AgentTaskQueue,
    private readonly githubPrService: GitHubPrService
  ) {}

  @Post("/api/v1/agent-tasks")
  async create(
    @Body() body: CreateAgentTaskInput,
    @Req() request: Request
  ): Promise<unknown> {
    const input = normalizeCreateInput(body);
    const result = await this.store.createAgentTask(input);
    if (!result) {
      throw new NotFoundException("Analysis report not found");
    }

    if (result.created) {
      await this.queue.enqueueAgentTask(toQueuePayload(result.task));
    }

    await this.store.appendAuditLog({
      organizationId: result.task.organizationId,
      actorType: "internal",
      action: result.created ? "agent_task_requested" : "agent_task_reused",
      resourceType: "agent_task",
      resourceId: result.task.id,
      metadata: {
        report_id: result.task.analysisReportId,
        task_type: result.task.taskType,
        source: result.task.source
      }
    });

    return apiOk(toAgentTaskDto(result.task), request);
  }

  @Get("/api/v1/agent-tasks/:taskId")
  async get(
    @Param("taskId") taskId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const task = await this.store.getAgentTask(taskId);
    if (!task) {
      throw new NotFoundException("Agent task not found");
    }
    return apiOk(toAgentTaskDto(task), request);
  }

  @Get("/api/v1/orgs/:orgId/agent-tasks")
  async listByOrg(
    @Param("orgId") orgId: string,
    @Query() query: { cursor?: string; limit?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
    const result = await this.store.listAgentTasksByOrg(
      orgId,
      { cursor: query.cursor, limit }
    );
    return apiOk(
      {
        items: result.items.map(toAgentTaskDto),
        next_cursor: result.next_cursor,
        has_more: result.has_more
      },
      request
    );
  }

  @Get("/api/v1/reports/:reportId/agent-tasks")
  async listByReport(
    @Param("reportId") reportId: string,
    @Query() query: { cursor?: string; limit?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
    const result = await this.store.listAgentTasksByReport(
      reportId,
      { cursor: query.cursor, limit }
    );
    return apiOk(
      {
        items: result.items.map(toAgentTaskDto),
        next_cursor: result.next_cursor,
        has_more: result.has_more
      },
      request
    );
  }

  @Post("/api/v1/agent-tasks/:taskId/cancel")
  async cancel(
    @Param("taskId") taskId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const current = await this.requireTask(taskId);
    if (current.status !== "queued" && current.status !== "running") {
      throw new BadRequestException("Only queued or running agent tasks can be cancelled");
    }
    const task = await this.store.cancelAgentTask(taskId);
    await this.auditTransition(task, "agent_task_cancelled");
    return apiOk(toAgentTaskDto(task!), request);
  }

  @Post("/api/v1/agent-tasks/:taskId/approve")
  async approve(
    @Param("taskId") taskId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const current = await this.requireTask(taskId);
    if (current.status !== "completed") {
      throw new BadRequestException("Only completed agent tasks can be approved");
    }
    const task = await this.store.approveAgentTask(taskId);
    await this.auditTransition(task, "agent_task_approved");
    return apiOk(toAgentTaskDto(task!), request);
  }

  @Post("/api/v1/agent-tasks/:taskId/reject")
  async reject(
    @Param("taskId") taskId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const current = await this.requireTask(taskId);
    if (current.status !== "completed" && current.status !== "verification_failed") {
      throw new BadRequestException("Only completed or verification-failed agent tasks can be rejected");
    }
    const task = await this.store.rejectAgentTask(taskId);
    await this.auditTransition(task, "agent_task_rejected");
    return apiOk(toAgentTaskDto(task!), request);
  }

  @Post("/api/v1/agent-tasks/:taskId/draft-pr")
  async createDraftPR(
    @Param("taskId") taskId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const current = await this.requireTask(taskId);
    if (current.status !== "approved") {
      throw new BadRequestException("Only approved agent tasks can create draft PRs");
    }

    try {
      const result = await this.githubPrService.createDraftPR(taskId);

      await this.store.appendAuditLog({
        organizationId: current.organizationId,
        actorType: "internal",
        action: "agent_task_draft_pr_created",
        resourceType: "agent_task",
        resourceId: taskId,
        metadata: {
          report_id: current.analysisReportId,
          task_type: current.taskType,
          pr_number: result.prNumber,
          pr_url: result.prUrl,
          branch_name: result.branchName
        }
      });

      return apiOk({
        task_id: taskId,
        draft_pr: {
          pr_number: result.prNumber,
          pr_url: result.prUrl,
          branch_name: result.branchName
        }
      }, request);
    } catch (err: any) {
      this.logger.error(`Failed to create draft PR for task ${taskId}: ${err.message}`, err.stack);
      throw new BadRequestException(`Failed to create draft PR: ${err.message}`);
    }
  }

  private async requireTask(taskId: string): Promise<AgentTaskRecord> {
    const task = await this.store.getAgentTask(taskId);
    if (!task) {
      throw new NotFoundException("Agent task not found");
    }
    return task;
  }

  private async auditTransition(
    task: AgentTaskRecord | null,
    action: string
  ): Promise<void> {
    if (!task) {
      return;
    }
    await this.store.appendAuditLog({
      organizationId: task.organizationId,
      actorType: "internal",
      action,
      resourceType: "agent_task",
      resourceId: task.id,
      metadata: {
        report_id: task.analysisReportId,
        task_type: task.taskType,
        status: task.status
      }
    });
  }
}

function normalizeCreateInput(
  body: CreateAgentTaskInput
): {
  reportId: string;
  taskType: AgentTaskType;
  source: Record<string, unknown>;
  instructions: string;
  provider?: string;
} {
  if (!body || typeof body !== "object") {
    throw new BadRequestException("Request body is required");
  }
  if (!body.report_id || typeof body.report_id !== "string") {
    throw new BadRequestException("report_id is required");
  }
  if (!AGENT_TASK_TYPES.includes(body.task_type as AgentTaskType)) {
    throw new BadRequestException("Unsupported agent task type");
  }
  const source = normalizeSource(body.source);
  const instructions =
    typeof body.instructions === "string" && body.instructions.trim().length > 0
      ? body.instructions.trim()
      : defaultInstructions(body.task_type as AgentTaskType, source);
  return {
    reportId: body.report_id,
    taskType: body.task_type as AgentTaskType,
    source,
    instructions,
    provider: body.provider
  };
}

function normalizeSource(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("source must be an object");
  }
  return value as Record<string, unknown>;
}

function defaultInstructions(
  taskType: AgentTaskType,
  source: Record<string, unknown>
): string {
  if (taskType === "add_test") {
    return "Generate a focused test patch for the referenced ShipGuard report item.";
  }
  if (taskType === "implement_fix") {
    return "Generate a focused fix patch for the referenced ShipGuard finding.";
  }
  return `Generate a focused ${taskType} patch for source ${JSON.stringify(source)}.`;
}

function toQueuePayload(task: AgentTaskRecord): AgentTaskQueuePayload {
  return {
    agent_task_id: task.id,
    organization_id: task.organizationId,
    repository_id: task.repositoryId,
    pull_request_id: task.pullRequestId,
    report_id: task.analysisReportId,
    head_sha: task.headSha ?? null
  };
}

export function toAgentTaskDto(task: AgentTaskRecord): AgentTaskDto {
  return {
    id: task.id,
    provider: task.provider,
    status: task.status,
    task_type: task.taskType,
    report_id: task.analysisReportId,
    pull_request_id: task.pullRequestId,
    repository_id: task.repositoryId,
    head_sha: task.headSha ?? null,
    source: task.source,
    instructions: task.instructions,
    patch: task.patch ? toAgentPatchDto(task.patch) : null,
    verification: task.sandboxRun ? toSandboxRunDto(task.sandboxRun) : null,
    error_code: task.errorCode ?? null,
    error_message: task.errorMessage ?? null,
    approved_at: task.approvedAt?.toISOString() ?? null,
    rejected_at: task.rejectedAt?.toISOString() ?? null,
    cancelled_at: task.cancelledAt?.toISOString() ?? null,
    created_at: task.createdAt?.toISOString() ?? null,
    updated_at: task.updatedAt?.toISOString() ?? null
  };
}

function toAgentPatchDto(patch: AgentPatchRecord): AgentTaskDto["patch"] {
  return {
    id: patch.id,
    agent_task_id: patch.agentTaskId,
    changed_files: patch.changedFiles,
    tests_added: patch.testsAdded,
    tests_run: patch.testsRun,
    explanation: patch.explanation,
    confidence: patch.confidence ?? null,
    known_limitations: patch.knownLimitations,
    patch: patch.patchText,
    created_at: patch.createdAt?.toISOString() ?? null
  };
}

function toSandboxRunDto(sandboxRun: SandboxRunRecord): AgentTaskDto["verification"] {
  return {
    id: sandboxRun.id,
    status: sandboxRun.status,
    policy: sandboxRun.policy,
    steps: sandboxRun.verificationSteps,
    created_at: sandboxRun.createdAt?.toISOString() ?? null
  };
}
