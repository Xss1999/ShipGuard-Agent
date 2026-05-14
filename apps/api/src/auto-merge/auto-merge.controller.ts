// ============================================================================
// Controlled Auto-Merge — REST API 控制器
// 提供自动合入配置管理、评估请求、状态查询和日志接口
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
import { AutoMergeConfigService } from "./auto-merge-config.service";
import type { AutoMergeConfigUpdate } from "./auto-merge-config.service";
import { AutoMergeEngineService } from "./auto-merge-engine.service";
import {
  isValidMergeMethod,
  /* AUTO_MERGE_STATUSES */
} from "./auto-merge-models";
import type {
  AutoMergeConfigRecord,
  AutoMergeCheckResult,
  AutoMergeEvaluation,
  AutoMergeLogRecord,
  MergeMethod,
} from "./auto-merge-models";
import type { RiskLevel } from "@shipguard/shared";

// ============================================================================
// DTO 类型定义
// TODO: 后续迁移到 @shipguard/shared 共享包
// ============================================================================

/** 自动合入配置 DTO（API 响应） */
interface AutoMergeConfigDto {
  id: string;
  repo_id: string;
  enabled: boolean;
  min_risk_level: string;
  required_ci_checks: string[];
  wait_hours: number;
  excluded_paths: string[];
  max_files_changed: number;
  require_tests: boolean;
  created_at: string;
  updated_at: string;
}

/** 评估结果 DTO */
interface AutoMergeEvaluationDto {
  can_merge: boolean;
  checks: AutoMergeCheckResultDto[];
  wait_until: string | null;
  risk_level: string | null;
  findings_count: number;
  ci_status: string;
}

/** 单项检查 DTO */
interface AutoMergeCheckResultDto {
  check_name: string;
  passed: boolean;
  details: string;
}

/** 自动合入日志 DTO */
interface AutoMergeLogDto {
  id: string;
  pr_id: string;
  merge_method: string;
  status: string;
  cancel_reason: string | null;
  failure_reason: string | null;
  merged_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 自动合入状态 DTO */
interface AutoMergeStatusDto {
  pr_id: string;
  status: string;
  can_merge: boolean | null;
  wait_until: string | null;
  evaluation: AutoMergeEvaluationDto | null;
  log: AutoMergeLogDto | null;
}

@Controller()
export class AutoMergeController {
  constructor(
    private readonly configService: AutoMergeConfigService,
    private readonly engineService: AutoMergeEngineService
  ) {}

  // ========================================================================
  // 配置管理
  // ========================================================================

  /**
   * 获取仓库的自动合入配置
   * GET /api/v1/repositories/:repoId/auto-merge-config
   */
  @Get("/api/v1/repositories/:repoId/auto-merge-config")
  @RequirePermission("repo:read")
  async getConfig(
    @Param("repoId") repoId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.configService.getConfig(repoId);
    return apiOk(toConfigDto(config), request);
  }

  /**
   * 更新仓库的自动合入配置
   * PUT /api/v1/repositories/:repoId/auto-merge-config
   */
  @Put("/api/v1/repositories/:repoId/auto-merge-config")
  @RequirePermission("repo:manage")
  async updateConfig(
    @Param("repoId") repoId: string,
    @Body() body: {
      enabled?: boolean;
      min_risk_level?: string;
      required_ci_checks?: string[];
      wait_hours?: number;
      excluded_paths?: string[];
      max_files_changed?: number;
      require_tests?: boolean;
      merge_method?: string;
    },
    @Req() request: Request
  ): Promise<unknown> {
    // 至少提供一个更新字段
    const updateKeys = Object.keys(body).filter(
      (key) => body[key as keyof typeof body] !== undefined
    );
    if (updateKeys.length === 0) {
      throw new BadRequestException("至少提供一个需要更新的配置项");
    }

    // 校验风险等级
    const validRiskLevels: RiskLevel[] = ["low", "medium", "high", "critical"];
    if (
      body.min_risk_level !== undefined &&
      !(validRiskLevels as string[]).includes(body.min_risk_level)
    ) {
      throw new BadRequestException(
        `min_risk_level 必须是 ${validRiskLevels.join("|")} 之一`
      );
    }

    // 校验 wait_hours
    if (body.wait_hours !== undefined) {
      if (typeof body.wait_hours !== "number" || body.wait_hours < 0.5 || body.wait_hours > 168) {
        throw new BadRequestException("wait_hours 必须在 0.5 ~ 168 之间");
      }
    }

    // 校验 max_files_changed
    if (body.max_files_changed !== undefined) {
      if (
        typeof body.max_files_changed !== "number" ||
        body.max_files_changed < 1 ||
        body.max_files_changed > 10000
      ) {
        throw new BadRequestException("max_files_changed 必须在 1 ~ 10000 之间");
      }
    }

    // 构建更新输入（snake_case → camelCase 映射）
    const updates: AutoMergeConfigUpdate = {};

    if (body.enabled !== undefined) updates.enabled = body.enabled;
    if (body.min_risk_level !== undefined) {
      updates.minRiskLevel = body.min_risk_level as RiskLevel;
    }
    if (body.required_ci_checks !== undefined) {
      updates.requiredCiChecks = body.required_ci_checks;
    }
    if (body.wait_hours !== undefined) updates.waitHours = body.wait_hours;
    if (body.excluded_paths !== undefined) {
      updates.excludedPaths = body.excluded_paths;
    }
    if (body.max_files_changed !== undefined) {
      updates.maxFilesChanged = body.max_files_changed;
    }
    if (body.require_tests !== undefined) updates.requireTests = body.require_tests;

    const config = await this.configService.updateConfig(repoId, updates);
    return apiOk(toConfigDto(config), request);
  }

  // ========================================================================
  // 自动合入操作
  // ========================================================================

  /**
   * 请求对指定 PR 执行自动合入
   * POST /api/v1/pull-requests/:prId/auto-merge
   */
  @Post("/api/v1/pull-requests/:prId/auto-merge")
  @RequirePermission("repo:write")
  async requestAutoMerge(
    @Param("prId") prId: string,
    @Body() body: { merge_method?: string },
    @Req() request: Request
  ): Promise<unknown> {
    // 校验合入方法
    const mergeMethod: MergeMethod = "merge";
    if (body.merge_method !== undefined) {
      if (!isValidMergeMethod(body.merge_method)) {
        throw new BadRequestException(
          `merge_method 必须是 merge|squash|rebase 之一`
        );
      }
    }
    const finalMethod: MergeMethod = body.merge_method as MergeMethod | undefined ?? "merge";

    // 先执行评估
    const evaluation = await this.engineService.evaluatePR(prId);

    if (!evaluation.canMerge) {
      // 返回评估结果（不通过）
      return apiOk(
        {
          requested: false,
          reason: "checks_failed",
          evaluation: toEvaluationDto(evaluation),
        },
        request
      );
    }

    // 检查通过，执行合入
    const log = await this.engineService.executeMerge(prId, finalMethod);

    return apiOk(
      {
        requested: true,
        log_id: log.id,
        status: log.status,
        wait_until: evaluation.waitUntil?.toISOString() ?? null,
        evaluation: toEvaluationDto(evaluation),
      },
      request
    );
  }

  /**
   * 取消等待中的自动合入
   * DELETE /api/v1/pull-requests/:prId/auto-merge
   */
  @Delete("/api/v1/pull-requests/:prId/auto-merge")
  @RequirePermission("repo:write")
  async cancelAutoMerge(
    @Param("prId") prId: string,
    @Body() body: { reason?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const reason = body.reason?.trim() || "用户手动取消";

    const log = await this.engineService.cancelAutoMerge(prId, reason);
    if (!log) {
      throw new NotFoundException("未找到进行中的自动合入请求");
    }

    return apiOk(
      {
        cancelled: true,
        log_id: log.id,
        reason: log.cancelReason,
      },
      request
    );
  }

  /**
   * 获取 PR 的当前自动合入状态
   * GET /api/v1/pull-requests/:prId/auto-merge-status
   */
  @Get("/api/v1/pull-requests/:prId/auto-merge-status")
  @RequirePermission("repo:read")
  async getAutoMergeStatus(
    @Param("prId") prId: string,
    @Req() request: Request
  ): Promise<unknown> {
    // 获取当前状态和最新评估
    const [log, evaluation] = await Promise.all([
      this.engineService.getAutoMergeStatus(prId),
      this.engineService.evaluatePR(prId),
    ]);

    const statusDto: AutoMergeStatusDto = {
      pr_id: prId,
      status: log?.status ?? "none",
      can_merge: evaluation.canMerge,
      wait_until: evaluation.waitUntil?.toISOString() ?? null,
      evaluation: toEvaluationDto(evaluation),
      log: log ? toLogDto(log) : null,
    };

    return apiOk(statusDto, request);
  }

  /**
   * 获取仓库的自动合入日志列表
   * GET /api/v1/repositories/:repoId/auto-merge-logs
   */
  @Get("/api/v1/repositories/:repoId/auto-merge-logs")
  @RequirePermission("repo:read")
  async getAutoMergeLogs(
    @Param("repoId") repoId: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(
      Math.max(parseInt(limitStr ?? "50", 10) || 50, 1),
      200
    );

    const logs = await this.engineService.getAutoMergeLogs(repoId);
    const items = logs.slice(0, limit).map(toLogDto);

    return apiOk(
      {
        items,
        total: logs.length,
      },
      request!
    );
  }
}

// ============================================================================
// DTO 转换函数
// ============================================================================

/**
 * 将内部 AutoMergeConfigRecord 转换为 API 响应 DTO（snake_case 风格）
 */
function toConfigDto(record: AutoMergeConfigRecord): AutoMergeConfigDto {
  return {
    id: record.id,
    repo_id: record.repoId,
    enabled: record.enabled,
    min_risk_level: record.minRiskLevel,
    required_ci_checks: record.requiredCiChecks,
    wait_hours: record.waitHours,
    excluded_paths: record.excludedPaths,
    max_files_changed: record.maxFilesChanged,
    require_tests: record.requireTests,
    created_at: record.createdAt?.toISOString?.() ?? new Date().toISOString(),
    updated_at: record.updatedAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

/**
 * 将内部 AutoMergeEvaluation 转换为 API 响应 DTO
 */
function toEvaluationDto(evaluation: AutoMergeEvaluation): AutoMergeEvaluationDto {
  return {
    can_merge: evaluation.canMerge,
    checks: evaluation.checks.map(toCheckDto),
    wait_until: evaluation.waitUntil?.toISOString() ?? null,
    risk_level: evaluation.riskLevel,
    findings_count: evaluation.findingsCount,
    ci_status: evaluation.ciStatus,
  };
}

/**
 * 将内部 AutoMergeCheckResult 转换为 API 响应 DTO
 */
function toCheckDto(check: AutoMergeCheckResult): AutoMergeCheckResultDto {
  return {
    check_name: check.checkName,
    passed: check.passed,
    details: check.details,
  };
}

/**
 * 将内部 AutoMergeLogRecord 转换为 API 响应 DTO
 */
function toLogDto(log: AutoMergeLogRecord): AutoMergeLogDto {
  return {
    id: log.id,
    pr_id: log.prId,
    merge_method: log.mergeMethod,
    status: log.status,
    cancel_reason: log.cancelReason,
    failure_reason: log.failureReason,
    merged_at: log.mergedAt?.toISOString() ?? null,
    created_at: log.createdAt.toISOString(),
    updated_at: log.updatedAt.toISOString(),
  };
}
