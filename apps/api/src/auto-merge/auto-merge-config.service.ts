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
    const now = new Date();

    const updated: Omit<import("../persistence/shipguard-store.port").AutoMergeConfigRecord, "createdAt" | "updatedAt"> = {
      id: current.id || stableId("amcfg", randomUUID()),
      orgId: "", // 需要从 repo 获取 orgId，TODO: 后续改进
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
   * TODO: 需从 store 获取仓库列表并按 orgId 过滤
   */
  listConfigsByOrg(orgId: string): AutoMergeConfigRecord[] {
    // TODO: 替换为 this.store.listAutoMergeConfigsByOrg(orgId)
    return [];
  }

  /**
   * 删除仓库的自动合入配置（恢复默认）
   *
   * TODO: 需要 store 支持 deleteAutoMergeConfig 方法
   */
  async deleteConfig(repoId: string): Promise<void> {
    // 配置不支持删除（由 store 管理），通过 updateConfig 禁用即可
    this.logger.warn(`deleteConfig 暂未实现，请通过 updateConfig 设置 enabled=false: repoId=${repoId}`);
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
