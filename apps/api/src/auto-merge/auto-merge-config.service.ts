// ============================================================================
// Controlled Auto-Merge — 配置管理服务
// 负责自动合入配置的 CRUD、默认值管理、合法性校验
// ============================================================================

import { Injectable, Inject, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import {
  getDefaultAutoMergeConfig,
  isRiskWithinThreshold,
  isValidMergeMethod,
} from "./auto-merge-models";
import type {
  AutoMergeConfigRecord,
  MergeMethod,
} from "./auto-merge-models";
import type { RiskLevel } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
} from "../persistence/shipguard-store.port";

// ============================================================================
// Auto-Merge 配置管理服务
// 使用 ShipGuardStore 持久化，不存在时返回默认配置
// ============================================================================

/** 配置更新输入类型 */
export interface AutoMergeConfigUpdate {
  enabled?: boolean;
  minRiskLevel?: RiskLevel;
  requiredCiChecks?: string[];
  waitHours?: number;
  excludedPaths?: string[];
  maxFilesChanged?: number;
  requireTests?: boolean;
  mergeMethod?: MergeMethod;
}

@Injectable()
export class AutoMergeConfigService {
  private readonly logger = new Logger(AutoMergeConfigService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 获取仓库的自动合入配置（不存在时返回默认配置）
   */
  async getConfig(repoId: string): Promise<AutoMergeConfigRecord> {
    const existing = await this.store.getAutoMergeConfig(repoId);
    if (existing) {
      return existing as unknown as AutoMergeConfigRecord;
    }

    return getDefaultAutoMergeConfig(repoId);
  }

  /**
   * 更新仓库的自动合入配置（不存在则创建）
   */
  async updateConfig(
    repoId: string,
    updates: AutoMergeConfigUpdate
  ): Promise<AutoMergeConfigRecord> {
    const current = await this.getConfig(repoId);

    // 从仓库记录获取 orgId（修复：之前硬编码为空字符串）
    const repo = await this.store.getRepository(repoId);
    const orgId = repo?.organizationId ?? current.orgId;

    const updated: Omit<import("../persistence/shipguard-store.port").AutoMergeConfigRecord, "createdAt" | "updatedAt"> = {
      id: current.id || stableId("amcfg", randomUUID()),
      orgId,
      repoId,
      enabled: updates.enabled ?? current.enabled,
      minRiskLevel: updates.minRiskLevel ?? current.minRiskLevel,
      requiredCiChecks: updates.requiredCiChecks ?? current.requiredCiChecks,
      waitHours: updates.waitHours ?? current.waitHours,
      excludedPaths: updates.excludedPaths ?? current.excludedPaths,
      maxFilesChanged: updates.maxFilesChanged ?? current.maxFilesChanged,
      requireTests: updates.requireTests ?? current.requireTests,
    };

    this.validateConfig(updated);

    const result = await this.store.saveAutoMergeConfig(updated);

    this.logger.log(
      `更新自动合入配置: repoId=${repoId}, enabled=${result.enabled}, minRisk=${result.minRiskLevel}, waitHours=${result.waitHours}`
    );

    return result as unknown as AutoMergeConfigRecord;
  }

  /**
   * 列出组织下所有仓库的自动合入配置
   *
   * 遍历组织下所有仓库，获取每个仓库的自动合入配置（排除默认配置）。
   */
  async listConfigsByOrg(orgId: string): Promise<AutoMergeConfigRecord[]> {
    const configs: AutoMergeConfigRecord[] = [];
    let cursor: string | undefined;

    // 分页遍历组织下的所有仓库
    do {
      const { items, next_cursor } = await this.store.listRepositoriesByOrganization(
        orgId,
        { cursor, limit: 100 }
      );
      cursor = next_cursor ?? undefined;

      for (const repo of items) {
        const config = await this.store.getAutoMergeConfig(repo.id);
        if (config) {
          configs.push(config as unknown as AutoMergeConfigRecord);
        }
      }
    } while (cursor);

    return configs;
  }

  /**
   * 删除仓库的自动合入配置（设为 disabled 即恢复默认行为）
   */
  async deleteConfig(repoId: string): Promise<void> {
    const existing = await this.store.getAutoMergeConfig(repoId);
    if (!existing) {
      return; // 无已存储配置，无需操作
    }

    // 设为 disabled 相当于删除（恢复默认配置行为）
    await this.store.saveAutoMergeConfig({
      ...existing,
      enabled: false,
    } as unknown as Omit<import("../persistence/shipguard-store.port").AutoMergeConfigRecord, "createdAt" | "updatedAt">);

    this.logger.log(`禁用自动合入配置: repoId=${repoId}`);
  }

  // ---- 校验逻辑 ----

  /**
   * 验证配置值的合法性
   */
  private validateConfig(config: Omit<import("../persistence/shipguard-store.port").AutoMergeConfigRecord, "createdAt" | "updatedAt">): void {
    const errors: string[] = [];

    // waitHours 范围：0.5 ~ 168 (30分钟 ~ 7天)
    if (typeof config.waitHours !== "number" || config.waitHours < 0.5 || config.waitHours > 168) {
      errors.push("waitHours 必须在 0.5 ~ 168 之间");
    }

    // maxFilesChanged 范围：1 ~ 10000
    if (
      typeof config.maxFilesChanged !== "number" ||
      config.maxFilesChanged < 1 ||
      config.maxFilesChanged > 10000
    ) {
      errors.push("maxFilesChanged 必须在 1 ~ 10000 之间");
    }

    // requiredCiChecks 必须是字符串数组
    if (!Array.isArray(config.requiredCiChecks)) {
      errors.push("requiredCiChecks 必须是字符串数组");
    } else {
      for (let i = 0; i < config.requiredCiChecks.length; i++) {
        if (typeof config.requiredCiChecks[i] !== "string" || config.requiredCiChecks[i].trim().length === 0) {
          errors.push(`requiredCiChecks[${i}] 必须是非空字符串`);
        }
      }
    }

    // excludedPaths 必须是字符串数组
    if (!Array.isArray(config.excludedPaths)) {
      errors.push("excludedPaths 必须是字符串数组");
    } else {
      for (let i = 0; i < config.excludedPaths.length; i++) {
        if (typeof config.excludedPaths[i] !== "string" || config.excludedPaths[i].trim().length === 0) {
          errors.push(`excludedPaths[${i}] 必须是非空字符串`);
        }
      }
    }

    // 如果启用，检查风险等级是否有效
    if (config.enabled) {
      const validRiskLevels: RiskLevel[] = ["low", "medium", "high", "critical"];
      if (!(validRiskLevels as string[]).includes(config.minRiskLevel)) {
        errors.push(
          `minRiskLevel 必须是 ${validRiskLevels.join("|")} 之一，当前值: ${config.minRiskLevel}`
        );
      }
    }

    if (errors.length > 0) {
      throw new Error(`配置校验失败: ${errors.join("; ")}`);
    }
  }
}
