import { Injectable, Inject, Logger, Optional } from "@nestjs/common";
import { SHIPGUARD_STORE, ShipGuardStore } from "../persistence/shipguard-store.port";
import { FeatureFlagProvider, FEATURE_FLAG_PROVIDER } from "./feature-flag.provider";
import type { FeatureFlagRecommendation, FeatureFlagState } from "@shipguard/shared";

@Injectable()
export class FeatureFlagService {
  private readonly logger = new Logger(FeatureFlagService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Optional()
    @Inject(FEATURE_FLAG_PROVIDER)
    private readonly provider?: FeatureFlagProvider
  ) {}

  /**
   * 获取组织下所有 feature flags 的状态
   */
  async getFlagsForOrganization(orgId: string): Promise<FeatureFlagState[]> {
    if (!this.provider) {
      this.logger.verbose(`未配置 Feature Flag Provider，跳过 flag 获取`);
      return [];
    }

    const config = await this.store.getFeatureFlagConfig(orgId);
    if (!config || !config.enabled) {
      this.logger.verbose(`组织 ${orgId} 未启用 Feature Flag`);
      return [];
    }

    if (!config.projectKey) {
      this.logger.warn(`组织 ${orgId} 的 Feature Flag 配置缺少 projectKey`);
      return [];
    }

    try {
      await this.provider.initialize();
      const flags = await this.provider.listFlags(config.projectKey);
      return flags;
    } catch (err: any) {
      this.logger.error(`获取组织 ${orgId} 的 flags 失败: ${err?.message ?? err}`);
      return [];
    }
  }

  /**
   * 分析变更的 feature flags 对 release 的影响
   * @param orgId 组织 ID
   * @param changedFlagKeys 变更涉及的 flag key 列表
   * @returns flag 建议列表
   */
  async analyzeFlagImpact(
    orgId: string,
    changedFlagKeys: string[]
  ): Promise<FeatureFlagRecommendation[]> {
    if (!this.provider) {
      this.logger.verbose("未配置 Feature Flag Provider，跳过 flag 影响分析");
      return [];
    }

    if (!changedFlagKeys || changedFlagKeys.length === 0) {
      return [];
    }

    const config = await this.store.getFeatureFlagConfig(orgId);
    if (!config || !config.enabled) {
      return [];
    }

    try {
      await this.provider.initialize();
    } catch (err: any) {
      this.logger.warn(`Feature Flag Provider 初始化失败: ${err?.message ?? err}`);
      return [];
    }

    const recommendations: FeatureFlagRecommendation[] = [];

    for (const flagKey of changedFlagKeys) {
      try {
        const state = await this.provider.getFlagState(flagKey);
        if (!state) continue;

        recommendations.push(this.buildRecommendation(flagKey, state));
      } catch (err: any) {
        this.logger.warn(`分析 flag ${flagKey} 失败: ${err?.message ?? err}`);
      }
    }

    return recommendations;
  }

  /** 根据 flag 状态生成 rollout 建议 */
  private buildRecommendation(
    flagKey: string,
    state: FeatureFlagState
  ): FeatureFlagRecommendation {
    let recommendation: string;
    let riskIfChanged: "low" | "medium" | "high";

    if (state.enabled && (state.rollout_percentage ?? 0) >= 100) {
      recommendation = "flag 已全量开启，无需灰度发布";
      riskIfChanged = "low";
    } else if (state.enabled && (state.rollout_percentage ?? 0) > 0) {
      recommendation = `flag 当前 ${state.rollout_percentage}% 灰度中，建议逐步提升至 100%`;
      riskIfChanged = "medium";
    } else if (!state.enabled) {
      recommendation = "flag 未启用，建议在发布前通过灰度逐步开启";
      riskIfChanged = "high";
    } else {
      recommendation = "建议确认 flag 状态后制定 rollout 计划";
      riskIfChanged = "medium";
    }

    return {
      flag_key: flagKey,
      current_state: state,
      recommendation,
      risk_if_changed: riskIfChanged
    };
  }
}
