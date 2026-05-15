// ============================================================================
// F32 - Multi-Environment Promotion Engine — 环境管理器
// 使用内存 Map 存储每个组织的三个部署环境，负责环境 CRUD 与状态管理
// ============================================================================

import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import type {
  DeploymentEnvironment,
  EnvironmentType,
  EnvironmentStatus,
  EnvironmentConfig,
  TestResult,
} from "./environment-models";
import {
  ENVIRONMENT_ORDER,
  DEFAULT_ENV_CONFIGS,
  ENVIRONMENT_NAMES,
} from "./environment-models";

/**
 * 环境管理器
 *
 * 管理每个组织的三个标准部署环境（development / staging / production）。
 * 当前使用内存存储，后续可迁移到 Prisma 持久化。
 */
@Injectable()
export class EnvironmentManager {
  private readonly logger = new Logger(EnvironmentManager.name);

  /** 内存存储：orgId → 环境列表 */
  private readonly store = new Map<string, DeploymentEnvironment[]>();

  // ==========================================================================
  // 查询方法
  // ==========================================================================

  /**
   * 获取组织的所有环境（若未初始化则自动创建默认环境）
   * @param orgId 组织 ID
   * @returns 环境记录列表（按推进顺序排列）
   */
  async getEnvironments(orgId: string): Promise<DeploymentEnvironment[]> {
    let envs = this.store.get(orgId);
    if (!envs || envs.length === 0) {
      await this.initializeEnvironments(orgId);
      envs = this.store.get(orgId)!;
    }
    // 按推进顺序排列
    return ENVIRONMENT_ORDER.map((type) =>
      envs!.find((e) => e.type === type)!
    ).filter(Boolean);
  }

  /**
   * 获取组织的特定环境
   * @param orgId 组织 ID
   * @param type 环境类型
   * @returns 环境记录，不存在则返回 null
   */
  async getEnvironment(
    orgId: string,
    type: EnvironmentType
  ): Promise<DeploymentEnvironment | null> {
    const envs = await this.getEnvironments(orgId);
    return envs.find((e) => e.type === type) ?? null;
  }

  // ==========================================================================
  // 初始化
  // ==========================================================================

  /**
   * 初始化组织的默认三个环境（首次使用时调用）
   * 若环境已存在则跳过，不会重复创建
   * @param orgId 组织 ID
   */
  async initializeEnvironments(orgId: string): Promise<void> {
    const existing = this.store.get(orgId);
    if (existing && existing.length > 0) {
      this.logger.verbose(`组织 ${orgId} 的环境已初始化，跳过`);
      return;
    }

    const now = new Date();
    const envs: DeploymentEnvironment[] = ENVIRONMENT_ORDER.map((type) => ({
      id: stableId("env", `${orgId}_${type}`),
      orgId,
      type,
      name: ENVIRONMENT_NAMES[type],
      currentVersion: null,
      currentWorkflowId: null,
      status: "idle" as EnvironmentStatus,
      lastDeployedAt: null,
      lastTestResult: null,
      config: { ...DEFAULT_ENV_CONFIGS[type] },
    }));

    this.store.set(orgId, envs);
    this.logger.log(
      `为组织 ${orgId} 初始化 ${envs.length} 个部署环境: ${envs.map((e) => e.name).join("、")}`
    );
  }

  // ==========================================================================
  // 状态更新
  // ==========================================================================

  /**
   * 更新环境状态（部署完成后调用）
   * @param orgId 组织 ID
   * @param type 环境类型
   * @param status 新状态
   * @param version 新部署的版本号（可选）
   */
  async updateEnvironmentStatus(
    orgId: string,
    type: EnvironmentType,
    status: EnvironmentStatus,
    version?: string
  ): Promise<void> {
    const env = await this.getEnvironment(orgId, type);
    if (!env) {
      this.logger.warn(`环境不存在: org=${orgId}, type=${type}`);
      return;
    }

    env.status = status;
    if (version) {
      env.currentVersion = version;
    }
    if (status === "ready") {
      env.lastDeployedAt = new Date();
    }

    this.logger.log(
      `环境 ${env.name}(${orgId}) 状态更新: ${status}${version ? `, 版本=${version}` : ""}`
    );
  }

  /**
   * 设置环境关联的工作流 ID
   * @param orgId 组织 ID
   * @param type 环境类型
   * @param workflowId 工作流 ID
   */
  async setWorkflowId(
    orgId: string,
    type: EnvironmentType,
    workflowId: string | null
  ): Promise<void> {
    const env = await this.getEnvironment(orgId, type);
    if (!env) return;
    env.currentWorkflowId = workflowId;
  }

  /**
   * 记录测试结果
   * @param orgId 组织 ID
   * @param type 环境类型
   * @param result 测试结果
   */
  async recordTestResult(
    orgId: string,
    type: EnvironmentType,
    result: TestResult
  ): Promise<void> {
    const env = await this.getEnvironment(orgId, type);
    if (!env) {
      this.logger.warn(`环境不存在，无法记录测试结果: org=${orgId}, type=${type}`);
      return;
    }

    env.lastTestResult = result;
    const status = result.passed ? "ready" : "failed";
    env.status = status;

    this.logger.log(
      `环境 ${env.name}(${orgId}) 测试${result.passed ? "通过" : "失败"}: ${result.passedTests}/${result.totalTests}`
    );
  }

  /**
   * 更新环境配置
   * @param orgId 组织 ID
   * @param type 环境类型
   * @param config 新配置（部分更新）
   */
  async updateEnvironmentConfig(
    orgId: string,
    type: EnvironmentType,
    config: Partial<EnvironmentConfig>
  ): Promise<void> {
    const env = await this.getEnvironment(orgId, type);
    if (!env) {
      throw new Error(`环境不存在: org=${orgId}, type=${type}`);
    }

    env.config = { ...env.config, ...config };
    this.logger.log(`环境 ${env.name}(${orgId}) 配置更新: ${JSON.stringify(config)}`);
  }
}
