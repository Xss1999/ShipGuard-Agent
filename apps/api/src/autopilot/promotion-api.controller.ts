// ============================================================================
// F32 - Multi-Environment Promotion Engine — REST API 控制器
// 提供环境列表、环境详情、推进触发、推进历史和环境配置接口
// ============================================================================

import {
  Controller,
  Get,
  Post,
  Put,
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
import { EnvironmentManager } from "./environment-manager";
import { PromotionEngine } from "./promotion-engine";
import {
  ENVIRONMENT_ORDER,
  getNextEnvironment,
} from "./environment-models";
import type {
  EnvironmentType,
  EnvironmentStatus,
  EnvironmentConfig,
  DeploymentEnvironment,
  PromotionRecord,
  TestResult,
} from "./environment-models";

// ============================================================================
// DTO 类型定义
// ============================================================================

/** 环境 DTO（API 响应） */
interface EnvironmentDto {
  id: string;
  org_id: string;
  type: EnvironmentType;
  name: string;
  current_version: string | null;
  current_workflow_id: string | null;
  status: EnvironmentStatus;
  last_deployed_at: string | null;
  last_test_result: TestResultDto | null;
  config: EnvironmentConfigDto;
}

/** 环境配置 DTO */
interface EnvironmentConfigDto {
  auto_promote: boolean;
  smoke_test_command: string | null;
  integration_test_command: string | null;
  require_manual_approval: boolean;
}

/** 测试结果 DTO */
interface TestResultDto {
  passed: boolean;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  duration: number;
  output: string;
  completed_at: string;
}

/** 推进记录 DTO */
interface PromotionDto {
  id: string;
  workflow_id: string;
  org_id: string;
  from_environment: EnvironmentType;
  to_environment: EnvironmentType;
  status: string;
  version: string;
  started_at: string;
  completed_at: string | null;
  test_result: TestResultDto | null;
  error: string | null;
}

/** 推进请求 Body */
interface PromoteRequestBody {
  workflow_id?: string;
  from: EnvironmentType;
  to?: EnvironmentType;
}

/** 环境配置更新 Body */
interface UpdateConfigRequestBody {
  auto_promote?: boolean;
  smoke_test_command?: string | null;
  integration_test_command?: string | null;
  require_manual_approval?: boolean;
}

// ============================================================================
// 工具函数
// ============================================================================

/** 校验环境类型是否合法 */
function isValidEnvironmentType(type: string): type is EnvironmentType {
  return ENVIRONMENT_ORDER.includes(type as EnvironmentType);
}

@Controller()
export class PromotionApiController {
  constructor(
    private readonly envManager: EnvironmentManager,
    private readonly promotionEngine: PromotionEngine
  ) {}

  // ========================================================================
  // 环境查询
  // ========================================================================

  /**
   * 获取组织的所有环境列表
   * GET /api/v1/orgs/:orgId/autopilot/environments
   */
  @Get("/api/v1/orgs/:orgId/autopilot/environments")
  @RequirePermission("autopilot:read")
  async getEnvironments(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const envs = await this.envManager.getEnvironments(orgId);
    return apiOk(envs.map(toEnvironmentDto), request);
  }

  /**
   * 获取特定环境详情
   * GET /api/v1/orgs/:orgId/autopilot/environments/:type
   */
  @Get("/api/v1/orgs/:orgId/autopilot/environments/:type")
  @RequirePermission("autopilot:read")
  async getEnvironment(
    @Param("orgId") orgId: string,
    @Param("type") type: string,
    @Req() request: Request
  ): Promise<unknown> {
    if (!isValidEnvironmentType(type)) {
      throw new BadRequestException(
        `环境类型必须是 ${ENVIRONMENT_ORDER.join("|")} 之一`
      );
    }

    const env = await this.envManager.getEnvironment(orgId, type as EnvironmentType);
    if (!env) {
      throw new NotFoundException(`环境 ${type} 不存在`);
    }

    return apiOk(toEnvironmentDto(env), request);
  }

  // ========================================================================
  // 推进操作
  // ========================================================================

  /**
   * 触发版本推进
   * POST /api/v1/orgs/:orgId/autopilot/promotions
   *
   * Body:
   * - workflow_id: 关联的工作流 ID（可选）
   * - from: 源环境类型（必填）
   * - to: 目标环境类型（可选，默认自动计算下一个环境）
   */
  @Post("/api/v1/orgs/:orgId/autopilot/promotions")
  @RequirePermission("autopilot:manage")
  async triggerPromotion(
    @Param("orgId") orgId: string,
    @Body() body: PromoteRequestBody,
    @Req() request: Request
  ): Promise<unknown> {
    // 校验 from
    if (!body.from || !isValidEnvironmentType(body.from)) {
      throw new BadRequestException(
        `from 必须是 ${ENVIRONMENT_ORDER.join("|")} 之一`
      );
    }

    // 自动计算目标环境
    const to = body.to ?? getNextEnvironment(body.from as EnvironmentType);
    if (!to) {
      throw new BadRequestException(
        `无法从 ${body.from} 推进：已是最终环境或无效跃迁`
      );
    }

    if (!isValidEnvironmentType(to)) {
      throw new BadRequestException(
        `to 必须是 ${ENVIRONMENT_ORDER.join("|")} 之一`
      );
    }

    // 校验推进顺序：目标环境必须在源环境之后
    const fromIdx = ENVIRONMENT_ORDER.indexOf(body.from as EnvironmentType);
    const toIdx = ENVIRONMENT_ORDER.indexOf(to);
    if (toIdx <= fromIdx) {
      throw new BadRequestException(
        `推进顺序错误：${body.from} → ${to}（只能向前推进）`
      );
    }

    // 生成默认 workflow_id（若未提供）
    const workflowId = body.workflow_id ?? `manual-${Date.now()}`;

    const record = await this.promotionEngine.promote(
      workflowId,
      orgId,
      body.from as EnvironmentType,
      to
    );

    return apiOk(toPromotionDto(record), request);
  }

  /**
   * 获取组织的推进历史
   * GET /api/v1/orgs/:orgId/autopilot/promotions
   */
  @Get("/api/v1/orgs/:orgId/autopilot/promotions")
  @RequirePermission("autopilot:read")
  async getPromotionHistory(
    @Param("orgId") orgId: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(
      Math.max(parseInt(limitStr ?? "50", 10) || 50, 1),
      100
    );

    const history = await this.promotionEngine.getPromotionHistory(orgId, limit);
    return apiOk(
      {
        items: history.map(toPromotionDto),
        total: history.length,
      },
      request!
    );
  }

  // ========================================================================
  // 环境配置
  // ========================================================================

  /**
   * 更新环境配置
   * PUT /api/v1/orgs/:orgId/autopilot/environments/:type/config
   */
  @Put("/api/v1/orgs/:orgId/autopilot/environments/:type/config")
  @RequirePermission("autopilot:manage")
  async updateEnvironmentConfig(
    @Param("orgId") orgId: string,
    @Param("type") type: string,
    @Body() body: UpdateConfigRequestBody,
    @Req() request: Request
  ): Promise<unknown> {
    if (!isValidEnvironmentType(type)) {
      throw new BadRequestException(
        `环境类型必须是 ${ENVIRONMENT_ORDER.join("|")} 之一`
      );
    }

    // 至少提供一个更新字段
    const updateKeys = Object.keys(body).filter(
      (key) => body[key as keyof UpdateConfigRequestBody] !== undefined
    );
    if (updateKeys.length === 0) {
      throw new BadRequestException("至少提供一个需要更新的配置项");
    }

    // 构建配置更新
    const config: Partial<EnvironmentConfig> = {};
    if (body.auto_promote !== undefined) config.autoPromote = body.auto_promote;
    if (body.smoke_test_command !== undefined) config.smokeTestCommand = body.smoke_test_command;
    if (body.integration_test_command !== undefined) config.integrationTestCommand = body.integration_test_command;
    if (body.require_manual_approval !== undefined) config.requireManualApproval = body.require_manual_approval;

    await this.envManager.updateEnvironmentConfig(
      orgId,
      type as EnvironmentType,
      config
    );

    // 返回更新后的环境
    const env = await this.envManager.getEnvironment(orgId, type as EnvironmentType);
    return apiOk(toEnvironmentDto(env!), request);
  }
}

// ============================================================================
// DTO 转换函数
// ============================================================================

/**
 * 将内部 DeploymentEnvironment 转换为 API 响应 DTO
 */
function toEnvironmentDto(env: DeploymentEnvironment): EnvironmentDto {
  return {
    id: env.id,
    org_id: env.orgId,
    type: env.type,
    name: env.name,
    current_version: env.currentVersion,
    current_workflow_id: env.currentWorkflowId,
    status: env.status,
    last_deployed_at: env.lastDeployedAt?.toISOString() ?? null,
    last_test_result: env.lastTestResult ? toTestResultDto(env.lastTestResult) : null,
    config: toConfigDto(env.config),
  };
}

/**
 * 将内部 EnvironmentConfig 转换为 API 响应 DTO
 */
function toConfigDto(config: EnvironmentConfig): EnvironmentConfigDto {
  return {
    auto_promote: config.autoPromote,
    smoke_test_command: config.smokeTestCommand,
    integration_test_command: config.integrationTestCommand,
    require_manual_approval: config.requireManualApproval,
  };
}

/**
 * 将内部 TestResult 转换为 API 响应 DTO
 */
function toTestResultDto(result: TestResult): TestResultDto {
  return {
    passed: result.passed,
    total_tests: result.totalTests,
    passed_tests: result.passedTests,
    failed_tests: result.failedTests,
    duration: result.duration,
    output: result.output,
    completed_at: result.completedAt.toISOString(),
  };
}

/**
 * 将内部 PromotionRecord 转换为 API 响应 DTO
 */
function toPromotionDto(record: PromotionRecord): PromotionDto {
  return {
    id: record.id,
    workflow_id: record.workflowId,
    org_id: record.orgId,
    from_environment: record.fromEnvironment,
    to_environment: record.toEnvironment,
    status: record.status,
    version: record.version,
    started_at: record.startedAt.toISOString(),
    completed_at: record.completedAt?.toISOString() ?? null,
    test_result: record.testResult ? toTestResultDto(record.testResult) : null,
    error: record.error,
  };
}
