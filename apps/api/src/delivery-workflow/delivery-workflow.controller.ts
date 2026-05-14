// ============================================================================
// T25 - Autonomous Delivery Workflow — REST API 控制器
// 提供工作流的创建、查询、审批、取消、恢复等 RESTful 端点
// ============================================================================

import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Req,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { WorkflowEngineService } from "./workflow-engine.service";
import { listWorkflowDefinitions } from "./workflow-definition";
import type {
  DeliveryWorkflowRecord,
  WorkflowStepExecutionRecord,
  WorkflowStepName,
  WorkflowSourceType,
  WorkflowStatus,
  WorkflowFilters,
  WorkflowDto,
  StepExecutionDto,
  WorkflowDefinitionDto,
} from "./workflow-models";
import { ALL_WORKFLOW_STEPS, STEP_DISPLAY_NAMES, isValidStepName } from "./workflow-models";

// ============================================================================
// 常量
// ============================================================================

const MAX_PAGE_SIZE = 100;

/** 合法的来源类型 */
const VALID_SOURCE_TYPES: WorkflowSourceType[] = ["issue", "pr", "manual"];

// ============================================================================
// 控制器
// ============================================================================

@Controller()
export class DeliveryWorkflowController {
  constructor(
    private readonly workflowEngine: WorkflowEngineService
  ) {}

  // ============ 工作流 CRUD ============

  /**
   * 启动新工作流
   * POST /api/v1/orgs/:orgId/repos/:repoId/delivery-workflows
   */
  @Post("/api/v1/orgs/:orgId/repos/:repoId/delivery-workflows")
  @RequirePermission("agent:create")
  async startWorkflow(
    @Param("orgId") orgId: string,
    @Param("repoId") repoId: string,
    @Body() body: {
      definition_id?: string;
      source_type: string;
      source_id: string;
      metadata?: Record<string, unknown>;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 输入校验
    if (!body.source_type || typeof body.source_type !== "string") {
      throw new BadRequestException("source_type 是必填字段");
    }
    if (!isValidSourceType(body.source_type)) {
      throw new BadRequestException(
        `source_type 必须是 ${VALID_SOURCE_TYPES.join("|")} 之一`
      );
    }
    if (!body.source_id || typeof body.source_id !== "string") {
      throw new BadRequestException("source_id 是必填字段");
    }

    // 校验 definition_id（如果提供）
    if (body.definition_id) {
      const defs = listWorkflowDefinitions();
      const found = defs.find((d) => d.id === body.definition_id);
      if (!found) {
        throw new BadRequestException(
          `definition_id "${body.definition_id}" 不存在，可用定义: ${defs.map((d) => d.id).join(", ")}`
        );
      }
    }

    const workflow = await this.workflowEngine.startWorkflow({
      orgId,
      repoId,
      definitionId: body.definition_id,
      sourceType: body.source_type as WorkflowSourceType,
      sourceId: body.source_id,
      metadata: body.metadata,
    });

    const stepExecs = await this.workflowEngine.getStepExecutions(workflow.id);

    return apiOk(toWorkflowDto(workflow, stepExecs), request!);
  }

  /**
   * 获取工作流详情
   * GET /api/v1/delivery-workflows/:workflowId
   */
  @Get("/api/v1/delivery-workflows/:workflowId")
  @RequirePermission("agent:read")
  async getWorkflow(
    @Param("workflowId") workflowId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const workflow = await this.workflowEngine.getWorkflow(workflowId);
    if (!workflow) {
      throw new NotFoundException(`工作流 ${workflowId} 不存在`);
    }

    const stepExecs = await this.workflowEngine.getStepExecutions(workflowId);

    return apiOk(toWorkflowDto(workflow, stepExecs), request!);
  }

  /**
   * 列出组织的工作流
   * GET /api/v1/orgs/:orgId/delivery-workflows
   */
  @Get("/api/v1/orgs/:orgId/delivery-workflows")
  @RequirePermission("agent:read")
  async listWorkflows(
    @Param("orgId") orgId: string,
    @Query("status") status?: string,
    @Query("definition_id") definitionId?: string,
    @Query("source_type") sourceType?: string,
    @Query("search") search?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = this.parsePageSize(limitStr);

    // 校验 status 参数
    if (status && !isValidWorkflowStatus(status)) {
      throw new BadRequestException(
        `status 参数无效: "${status}"，有效值: pending, running, completed, failed, cancelled, paused`
      );
    }

    // 校验 source_type 参数
    if (sourceType && !isValidSourceType(sourceType)) {
      throw new BadRequestException(
        `source_type 参数无效: "${sourceType}"，有效值: issue, pr, manual`
      );
    }

    const filters: WorkflowFilters = {
      status: status as WorkflowStatus | undefined,
      definitionId: definitionId || undefined,
      sourceType: sourceType as WorkflowSourceType | undefined,
      search: search || undefined,
    };

    const result = await this.workflowEngine.listWorkflows(
      orgId,
      filters,
      { cursor: cursor || undefined, limit }
    );

    // 将每个工作流转换为 DTO（不含步骤详情以节省响应大小）
    const items = await Promise.all(
      result.items.map(async (wf) => {
        const steps = await this.workflowEngine.getStepExecutions(wf.id);
        return {
          id: wf.id,
          org_id: wf.orgId,
          repo_id: wf.repoId,
          definition_id: wf.definitionId,
          source_type: wf.sourceType,
          source_id: wf.sourceId,
          status: wf.status,
          current_step: wf.currentStep,
          metadata: wf.metadata,
          created_at: wf.createdAt.toISOString(),
          updated_at: wf.updatedAt.toISOString(),
          // 列表视图不包含完整步骤详情
          step_count: steps.length,
        };
      })
    );

    return apiOk(
      {
        items,
        next_cursor: result.next_cursor,
        has_more: result.has_more,
      },
      request!
    );
  }

  /**
   * 审批步骤（人工审批闸门）
   * POST /api/v1/delivery-workflows/:workflowId/approve/:step
   */
  @Post("/api/v1/delivery-workflows/:workflowId/approve/:step")
  @RequirePermission("agent:approve")
  async approveStep(
    @Param("workflowId") workflowId: string,
    @Param("step") step: string,
    @Body() body: {
      approved: boolean;
      approver_id?: string;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 校验步骤名称
    if (!isValidStepName(step)) {
      throw new BadRequestException(
        `步骤 "${step}" 无效，有效值: ${ALL_WORKFLOW_STEPS.join(", ")}`
      );
    }

    // 校验 approved 字段
    if (body.approved === undefined || typeof body.approved !== "boolean") {
      throw new BadRequestException("approved 字段为必填项（true/false）");
    }

    const approverId = body.approver_id ?? "system";

    // 校验工作流存在
    const workflow = await this.workflowEngine.getWorkflow(workflowId);
    if (!workflow) {
      throw new NotFoundException(`工作流 ${workflowId} 不存在`);
    }

    const stepExecuted = await this.workflowEngine.approveStep(
      workflowId,
      step as WorkflowStepName,
      approverId,
      body.approved
    );

    return apiOk(toStepExecutionDto(stepExecuted), request!);
  }

  /**
   * 取消工作流
   * POST /api/v1/delivery-workflows/:workflowId/cancel
   */
  @Post("/api/v1/delivery-workflows/:workflowId/cancel")
  @RequirePermission("agent:create")
  async cancelWorkflow(
    @Param("workflowId") workflowId: string,
    @Body() body: {
      reason?: string;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 校验工作流存在
    const existing = await this.workflowEngine.getWorkflow(workflowId);
    if (!existing) {
      throw new NotFoundException(`工作流 ${workflowId} 不存在`);
    }

    const cancelled = await this.workflowEngine.cancelWorkflow(
      workflowId,
      body.reason
    );

    const stepExecs = await this.workflowEngine.getStepExecutions(workflowId);

    return apiOk(
      {
        workflow: toWorkflowDto(cancelled, stepExecs),
        cancelled: true,
      },
      request!
    );
  }

  /**
   * 恢复已暂停的工作流
   * POST /api/v1/delivery-workflows/:workflowId/resume
   */
  @Post("/api/v1/delivery-workflows/:workflowId/resume")
  @RequirePermission("agent:create")
  async resumeWorkflow(
    @Param("workflowId") workflowId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    // 校验工作流存在
    const existing = await this.workflowEngine.getWorkflow(workflowId);
    if (!existing) {
      throw new NotFoundException(`工作流 ${workflowId} 不存在`);
    }

    const resumed = await this.workflowEngine.resumeWorkflow(workflowId);
    const stepExecs = await this.workflowEngine.getStepExecutions(workflowId);

    return apiOk(toWorkflowDto(resumed, stepExecs), request!);
  }

  // ============ 定义查询 ============

  /**
   * 列出所有可用工作流定义
   * GET /api/v1/orgs/:orgId/delivery-workflows/definitions
   */
  @Get("/api/v1/orgs/:orgId/delivery-workflows/definitions")
  @RequirePermission("agent:read")
  async listDefinitions(
    @Param("orgId") _orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const definitions = listWorkflowDefinitions();

    return apiOk(
      {
        items: definitions.map(toDefinitionDto),
      },
      request!
    );
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 解析分页 size 参数
   */
  private parsePageSize(limitStr?: string): number {
    if (!limitStr) return 20;
    const parsed = parseInt(limitStr, 10);
    if (isNaN(parsed) || parsed < 1) return 20;
    return Math.min(parsed, MAX_PAGE_SIZE);
  }
}

// ============================================================================
// DTO 转换函数
// ============================================================================

/**
 * 将内部 DeliveryWorkflowRecord 转换为 API 响应 DTO（snake_case）
 */
function toWorkflowDto(
  record: DeliveryWorkflowRecord,
  stepExecs: WorkflowStepExecutionRecord[]
): WorkflowDto {
  return {
    id: record.id,
    org_id: record.orgId,
    repo_id: record.repoId,
    definition_id: record.definitionId,
    source_type: record.sourceType,
    source_id: record.sourceId,
    status: record.status,
    current_step: record.currentStep,
    metadata: record.metadata,
    steps: stepExecs.map(toStepExecutionDto),
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
  };
}

/**
 * 将内部 WorkflowStepExecutionRecord 转换为 API 响应 DTO（snake_case）
 */
function toStepExecutionDto(
  record: WorkflowStepExecutionRecord
): StepExecutionDto {
  return {
    id: record.id,
    step_name: record.stepName,
    status: record.status,
    evidence: record.evidence,
    confidence: record.confidence,
    audit_log: record.auditLog,
    approved_by: record.approvedBy,
    approved_at: record.approvedAt?.toISOString() ?? null,
    started_at: record.startedAt?.toISOString() ?? null,
    completed_at: record.completedAt?.toISOString() ?? null,
    error: record.error,
  };
}

/**
 * 将 WorkflowDefinition 转换为 API 响应 DTO
 */
function toDefinitionDto(def: {
  id: string;
  name: string;
  description: string;
  steps: Array<{ name: string }>;
  tags: string[];
}): WorkflowDefinitionDto {
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    step_names: def.steps.map((s) => s.name as WorkflowStepName),
    tags: def.tags,
  };
}

// ============================================================================
// 输入校验函数
// ============================================================================

/** 校验 source_type 参数 */
function isValidSourceType(value: string): value is WorkflowSourceType {
  return (VALID_SOURCE_TYPES as string[]).includes(value);
}

/** 校验 status 参数 */
function isValidWorkflowStatus(value: string): value is WorkflowStatus {
  const validStatuses: WorkflowStatus[] = [
    "pending", "running", "completed", "failed", "cancelled", "paused",
  ];
  return (validStatuses as string[]).includes(value);
}
