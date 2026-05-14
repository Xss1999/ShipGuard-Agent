// ============================================================================
// Policy-as-Code Engine — REST API 控制器
// 提供策略的 CRUD、评估和模板接口
// ============================================================================

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  Req,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { PolicyEngineService } from "./policy-engine.service";
import type {
  PolicyRecord,
  PolicyTemplate,
  PolicyEvaluationContext,
  PolicyListResult,
  PolicyEvaluationResult,
  PolicyViolation,
} from "./policy-models";

// ============================================================================
// TODO: 后续迁移到 @shipguard/shared 作为 DTO
// ============================================================================

/** 策略列表项 DTO（返回给前端） */
interface PolicyDto {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  condition: unknown[];
  action: string;
  severity: string;
  enabled: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

/** 策略模板 DTO */
interface PolicyTemplateDto {
  name: string;
  display_name: string;
  description: string;
  default_condition: unknown[];
  default_action: string;
  default_severity: string;
  tags: string[];
}

@Controller()
export class PolicyEngineController {
  constructor(
    private readonly policyEngine: PolicyEngineService
  ) {}

  // ============ 策略 CRUD ============

  /**
   * 列出组织的所有策略
   * GET /api/v1/orgs/:orgId/policies
   */
  @Get("/api/v1/orgs/:orgId/policies")
  @RequirePermission("repo:rules")
  async listPolicies(
    @Param("orgId") orgId: string,
    @Query("enabled") enabledStr?: string,
    @Query("action") action?: string,
    @Query("severity") severity?: string,
    @Query("search") search?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(
      Math.max(parseInt(limitStr ?? "20", 10) || 20, 1),
      100
    );

    const result = await this.policyEngine.listPolicies(
      orgId,
      {
        enabled: enabledStr !== undefined ? enabledStr === "true" : undefined,
        action: action as PolicyRecord["action"] | undefined,
        severity: severity as PolicyRecord["severity"] | undefined,
        search: search || undefined,
      },
      { cursor: cursor || undefined, limit }
    );

    return apiOk(
      {
        items: result.items.map(toPolicyDto),
        next_cursor: result.next_cursor,
        has_more: result.has_more,
      },
      request!
    );
  }

  /**
   * 获取单条策略详情
   * GET /api/v1/policies/:policyId
   */
  @Get("/api/v1/policies/:policyId")
  @RequirePermission("repo:rules")
  async getPolicy(
    @Param("policyId") policyId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const policy = await this.policyEngine.getPolicy(policyId);
    if (!policy) {
      return apiOk(null, request!);
    }
    return apiOk(toPolicyDto(policy), request!);
  }

  /**
   * 创建新策略
   * POST /api/v1/orgs/:orgId/policies
   */
  @Post("/api/v1/orgs/:orgId/policies")
  @RequirePermission("repo:rules")
  async createPolicy(
    @Param("orgId") orgId: string,
    @Body() body: {
      name: string;
      description: string;
      condition: unknown[];
      action: string;
      severity: string;
      enabled?: boolean;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 输入校验
    if (!body.name || typeof body.name !== "string" || body.name.trim().length === 0) {
      throw new BadRequestException("name 是必填字段");
    }
    if (!body.description || typeof body.description !== "string") {
      throw new BadRequestException("description 是必填字段");
    }
    if (!Array.isArray(body.condition) || body.condition.length === 0) {
      throw new BadRequestException("condition 必须是非空数组");
    }
    if (!body.action || typeof body.action !== "string") {
      throw new BadRequestException("action 是必填字段");
    }
    if (!body.severity || typeof body.severity !== "string") {
      throw new BadRequestException("severity 是必填字段");
    }

    // 校验 action/severity 值合法性
    const validActions = ["block", "require_approval", "require_additional_review", "notify", "warn"];
    if (!validActions.includes(body.action)) {
      throw new BadRequestException(
        `action 必须是 ${validActions.join("|")} 之一`
      );
    }
    const validSeverities = ["critical", "high", "medium", "low"];
    if (!validSeverities.includes(body.severity)) {
      throw new BadRequestException(
        `severity 必须是 ${validSeverities.join("|")} 之一`
      );
    }

    const policy = await this.policyEngine.createPolicy(orgId, {
      name: body.name.trim(),
      description: body.description.trim(),
      condition: body.condition as PolicyRecord["condition"],
      action: body.action as PolicyRecord["action"],
      severity: body.severity as PolicyRecord["severity"],
      enabled: body.enabled,
    });

    return apiOk(toPolicyDto(policy), request!);
  }

  /**
   * 更新策略
   * PUT /api/v1/policies/:policyId
   */
  @Put("/api/v1/policies/:policyId")
  @RequirePermission("repo:rules")
  async updatePolicy(
    @Param("policyId") policyId: string,
    @Body() body: {
      name?: string;
      description?: string;
      condition?: unknown[];
      action?: string;
      severity?: string;
      enabled?: boolean;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 至少提供一个更新字段
    const hasUpdates = Object.keys(body).some(
      (key) => body[key as keyof typeof body] !== undefined
    );
    if (!hasUpdates) {
      throw new BadRequestException("至少提供一个需要更新的字段");
    }

    // 校验 action/severity 值合法性
    if (body.action !== undefined) {
      const validActions = ["block", "require_approval", "require_additional_review", "notify", "warn"];
      if (!validActions.includes(body.action)) {
        throw new BadRequestException(
          `action 必须是 ${validActions.join("|")} 之一`
        );
      }
    }
    if (body.severity !== undefined) {
      const validSeverities = ["critical", "high", "medium", "low"];
      if (!validSeverities.includes(body.severity)) {
        throw new BadRequestException(
          `severity 必须是 ${validSeverities.join("|")} 之一`
        );
      }
    }

    const policy = await this.policyEngine.updatePolicy(policyId, {
      name: body.name?.trim(),
      description: body.description?.trim(),
      condition: body.condition as PolicyRecord["condition"] | undefined,
      action: body.action as PolicyRecord["action"] | undefined,
      severity: body.severity as PolicyRecord["severity"] | undefined,
      enabled: body.enabled,
    });

    return apiOk(toPolicyDto(policy), request!);
  }

  /**
   * 软删除策略
   * DELETE /api/v1/policies/:policyId
   */
  @Delete("/api/v1/policies/:policyId")
  @RequirePermission("repo:rules")
  async deletePolicy(
    @Param("policyId") policyId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    await this.policyEngine.deletePolicy(policyId);
    return apiOk({ deleted: true }, request!);
  }

  // ============ 策略评估 ============

  /**
   * 在给定上下文下评估策略
   * POST /api/v1/orgs/:orgId/policies/evaluate
   */
  @Post("/api/v1/orgs/:orgId/policies/evaluate")
  @RequirePermission("repo:rules")
  async evaluatePolicies(
    @Param("orgId") orgId: string,
    @Body() body: { context: PolicyEvaluationContext },
    @Req() request?: Request
  ): Promise<unknown> {
    if (!body.context || typeof body.context !== "object") {
      throw new BadRequestException("context 是必填字段");
    }

    const context = body.context as PolicyEvaluationContext;

    // 确保 context 中包含 organizationId
    if (!context.organizationId) {
      context.organizationId = orgId;
    }

    const summary = await this.policyEngine.evaluatePolicies(orgId, context);

    return apiOk(
      {
        organization_id: summary.organizationId,
        passed_count: summary.passedCount,
        failed_count: summary.failedCount,
        all_passed: summary.allPassed,
        effective_action: summary.effectiveAction,
        effective_severity: summary.effectiveSeverity,
        results: summary.results.map((r: PolicyEvaluationResult) => ({
          policy_id: r.policyId,
          policy_name: r.policyName,
          passed: r.passed,
          severity: r.severity,
          action: r.action,
          message: r.message,
          violations: r.violations.map((v: PolicyViolation) => ({
            failed_field: v.failedField,
            expected_value: v.expectedValue,
            actual_value: v.actualValue,
            description: v.description,
          })),
        })),
      },
      request!
    );
  }

  // ============ 模板 ============

  /**
   * 列出所有内置策略模板
   * GET /api/v1/orgs/:orgId/policies/templates
   */
  @Get("/api/v1/orgs/:orgId/policies/templates")
  @RequirePermission("repo:rules")
  async listTemplates(
    @Param("orgId") _orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const templates = this.policyEngine.listTemplates();
    return apiOk(
      { items: templates.map(toTemplateDto) },
      request!
    );
  }

  /**
   * 从模板创建策略
   * POST /api/v1/orgs/:orgId/policies/from-template/:templateName
   */
  @Post("/api/v1/orgs/:orgId/policies/from-template/:templateName")
  @RequirePermission("repo:rules")
  async createFromTemplate(
    @Param("orgId") orgId: string,
    @Param("templateName") templateName: string,
    @Body() body: {
      name?: string;
      description?: string;
      action?: string;
      severity?: string;
      enabled?: boolean;
    },
    @Req() request?: Request
  ): Promise<unknown> {
    // 校验 action/severity 覆盖值
    const overrides: Record<string, unknown> = {};
    if (body.action !== undefined) {
      const validActions = ["block", "require_approval", "require_additional_review", "notify", "warn"];
      if (!validActions.includes(body.action)) {
        throw new BadRequestException(
          `action 必须是 ${validActions.join("|")} 之一`
        );
      }
      overrides.action = body.action;
    }
    if (body.severity !== undefined) {
      const validSeverities = ["critical", "high", "medium", "low"];
      if (!validSeverities.includes(body.severity)) {
        throw new BadRequestException(
          `severity 必须是 ${validSeverities.join("|")} 之一`
        );
      }
      overrides.severity = body.severity;
    }
    if (body.name !== undefined) overrides.name = body.name.trim();
    if (body.description !== undefined) overrides.description = body.description.trim();
    if (body.enabled !== undefined) overrides.enabled = body.enabled;

    const policy = await this.policyEngine.createFromTemplate(
      orgId,
      templateName,
      overrides as Parameters<PolicyEngineService["createFromTemplate"]>[2]
    );

    return apiOk(toPolicyDto(policy), request!);
  }
}

// ============================================================================
// DTO 转换函数
// ============================================================================

/**
 * 将内部 PolicyRecord 转换为 API 响应 DTO（snake_case 风格）
 */
function toPolicyDto(record: PolicyRecord): PolicyDto {
  return {
    id: record.id,
    organization_id: record.organizationId,
    name: record.name,
    description: record.description,
    condition: record.condition as unknown[],
    action: record.action,
    severity: record.severity,
    enabled: record.enabled,
    version: record.version,
    created_at: record.createdAt?.toISOString?.() ?? new Date().toISOString(),
    updated_at: record.updatedAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

/**
 * 将 PolicyTemplate 转换为 API 响应 DTO
 */
function toTemplateDto(template: PolicyTemplate): PolicyTemplateDto {
  return {
    name: template.name,
    display_name: template.displayName,
    description: template.description,
    default_condition: template.defaultCondition as unknown[],
    default_action: template.defaultAction,
    default_severity: template.defaultSeverity,
    tags: template.tags,
  };
}
