// ============================================================================
// Controlled Auto-Merge — 配置管理服务
// 负责自动合入配置的 CRUD、默认值管理、合法性校验
// ============================================================================

import { Injectable, Logger } from "@nestjs/common";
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

// ============================================================================
// TODO: 后续接入 SHIPGUARD_STORE 持久化
// 当前使用内存 Map 存储，完整实现需：
//   1. 在 shipguard-store.port.ts 添加 AutoMergeConfigStore 接口方法
//   2. 在 prisma-shipguard-store.ts 实现 Prisma 持久化
//   3. 在 prisma/schema.prisma 添加 AutoMergeConfig 模型
// ============================================================================

/** 内存配置存储（临时方案） */
const configStore = new Map<string, AutoMergeConfigRecord>();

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

  /**
   * 获取仓库的自动合入配置（不存在时返回默认配置）
   */
  getConfig(repoId: string): AutoMergeConfigRecord {
    // TODO: 替换为 this.store.getAutoMergeConfig(repoId)
    const existing = configStore.get(repoId);
    if (existing) {
      return existing;
    }

    // 返回默认配置（不持久化，直到用户显式保存）
    return getDefaultAutoMergeConfig(repoId);
  }

  /**
   * 更新仓库的自动合入配置（不存在则创建）
   */
  updateConfig(
    repoId: string,
    updates: AutoMergeConfigUpdate
  ): AutoMergeConfigRecord {
    // 获取当前配置（或默认值）
    const current = this.getConfig(repoId);
    const now = new Date();

    // 合并更新
    const updated: AutoMergeConfigRecord = {
      id: current.id || stableId("amcfg", randomUUID()),
      repoId,
      enabled: updates.enabled ?? current.enabled,
      minRiskLevel: updates.minRiskLevel ?? current.minRiskLevel,
      requiredCiChecks: updates.requiredCiChecks ?? current.requiredCiChecks,
      waitHours: updates.waitHours ?? current.waitHours,
      excludedPaths: updates.excludedPaths ?? current.excludedPaths,
      maxFilesChanged: updates.maxFilesChanged ?? current.maxFilesChanged,
      requireTests: updates.requireTests ?? current.requireTests,
      createdAt: current.createdAt || now,
      updatedAt: now,
    };

    // 校验合并后的配置
    this.validateConfig(updated);

    // TODO: 替换为 this.store.upsertAutoMergeConfig(repoId, updated)
    configStore.set(repoId, updated);

    this.logger.log(
      `更新自动合入配置: repoId=${repoId}, enabled=${updated.enabled}, minRisk=${updated.minRiskLevel}, waitHours=${updated.waitHours}`
    );

    return updated;
  }

  /**
   * 列出组织下所有仓库的自动合入配置
   *
   * TODO: 需从 store 获取仓库列表并按 orgId 过滤
   * 当前按 configStore 中的 repoId 前缀匹配（临时方案）
   */
  listConfigsByOrg(orgId: string): AutoMergeConfigRecord[] {
    // TODO: 替换为 this.store.listAutoMergeConfigsByOrg(orgId)
    // 当前返回所有已存储配置（不做过滤）
    return Array.from(configStore.values()).sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
    );
  }

  /**
   * 删除仓库的自动合入配置（恢复默认）
   */
  deleteConfig(repoId: string): void {
    // TODO: 替换为 this.store.deleteAutoMergeConfig(repoId)
    configStore.delete(repoId);
    this.logger.log(`删除自动合入配置: repoId=${repoId}`);
  }

  // ---- 校验逻辑 ----

  /**
   * 验证配置值的合法性
   */
  private validateConfig(config: AutoMergeConfigRecord): void {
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
