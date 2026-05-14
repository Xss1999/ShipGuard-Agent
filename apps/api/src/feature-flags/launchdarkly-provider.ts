import { Injectable, Logger } from "@nestjs/common";
import { FeatureFlagProvider } from "./feature-flag.provider";
import type { FeatureFlagState } from "@shipguard/shared";

/** LaunchDarkly feature flag 状态 */
interface LDFlagItem {
  key: string;
  name: string;
  kind: string;
  temporary: boolean;
  maintainer?: { _id: string };
  environments?: Record<string, {
    on: boolean;
    archived: boolean;
    targets?: Array<{ values: string[] }>;
    rules?: Array<{ id: string; description?: string }>;
    fallthrough?: { variation: number };
  }>;
  _links?: Record<string, unknown>;
}

/** LaunchDarkly flag 列表响应（paginated） */
interface LDFlagsResponse {
  items: LDFlagItem[];
  _links?: Record<string, unknown>;
  totalCount?: number;
}

@Injectable()
export class LaunchDarklyProvider implements FeatureFlagProvider {
  private readonly logger = new Logger(LaunchDarklyProvider.name);
  private client: unknown = null;
  private fetchFn: typeof fetch;

  constructor(
    private readonly sdkKey: string,
    private readonly environment: string = "production"
  ) {
    this.fetchFn = globalThis.fetch.bind(globalThis);
  }

  async initialize(): Promise<void> {
    try {
      // 使用动态 require + try/catch，因为 LD SDK 是可选依赖
      const ldSdk = require("launchdarkly-node-server-sdk");
      if (!ldSdk?.init) {
        throw new Error("launchdarkly-node-server-sdk 未正确加载，init 方法不可用");
      }

      this.client = ldSdk.init(this.sdkKey);
      // 等待 client 就绪（最长 5 秒）
      await Promise.race([
        new Promise<void>((resolve) => {
          (this.client as any)?.waitForInitialization?.({ timeout: 5 }).then(() => resolve());
        }),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error("LD client 初始化超时")), 6000)
        )
      ]);
      this.logger.log("LaunchDarkly client 初始化完成");
    } catch (err: any) {
      if (err?.code === "MODULE_NOT_FOUND") {
        throw new Error(
          "launchdarkly-node-server-sdk 未安装。请运行: npm install launchdarkly-node-server-sdk"
        );
      }
      this.logger.error(`LaunchDarkly 初始化失败: ${err?.message ?? err}`);
      throw err;
    }
  }

  async listFlags(projectKey: string): Promise<FeatureFlagState[]> {
    const baseUrl = "https://app.launchdarkly.com";
    const url = `${baseUrl}/api/v2/flags/${encodeURIComponent(projectKey)}`;

    try {
      const res = await this.fetchFn(url, {
        headers: {
          Authorization: this.sdkKey,
          "Content-Type": "application/json"
        }
      });

      if (!res.ok) {
        this.logger.warn(`LD API 返回 ${res.status}: ${res.statusText}`);
        return [];
      }

      const data: LDFlagsResponse = (await res.json()) as LDFlagsResponse;
      if (!data?.items || !Array.isArray(data.items)) {
        return [];
      }

      return data.items.map((item) => this.ldFlagToState(item));
    } catch (err: any) {
      this.logger.error(`获取 LD flags 失败: ${err?.message ?? err}`);
      return [];
    }
  }

  async getFlagState(flagKey: string): Promise<FeatureFlagState | null> {
    if (!this.client) {
      this.logger.warn("LD client 未初始化，无法获取 flag 状态");
      return null;
    }

    try {
      const detail = await (this.client as any).variationDetail(flagKey, { key: "shipguard-bot" }, false);
      return {
        key: flagKey,
        name: flagKey,
        enabled: Boolean(detail?.value),
        rollout_percentage: null,
        targeting_rules: []
      };
    } catch (err: any) {
      this.logger.error(`获取 LD flag ${flagKey} 状态失败: ${err?.message ?? err}`);
      return null;
    }
  }

  async close(): Promise<void> {
    if (this.client && typeof (this.client as any)?.close === "function") {
      try {
        await (this.client as any).close();
        this.logger.log("LaunchDarkly client 已关闭");
      } catch (err: any) {
        this.logger.warn(`关闭 LD client 时出错: ${err?.message ?? err}`);
      }
    }
  }

  /** 将 LD API 返回的 flag 转换为 FeatureFlagState */
  private ldFlagToState(item: LDFlagItem): FeatureFlagState {
    const envConfig = item.environments?.[this.environment];
    const enabled = envConfig?.on ?? false;

    // 计算 rollout percentage（基于 targeting rules）
    let rolloutPercentage: number | null = null;
    if (envConfig?.fallthrough?.variation !== undefined) {
      rolloutPercentage = envConfig.on ? 100 : 0;
    }

    const targetingRules: Array<{ rule_name: string; variation: string }> = [];
    if (envConfig?.rules) {
      for (const rule of envConfig.rules) {
        targetingRules.push({
          rule_name: rule.id,
          variation: rule.description ?? `rule_${rule.id}`
        });
      }
    }

    return {
      key: item.key,
      name: item.name,
      enabled,
      rollout_percentage: rolloutPercentage,
      targeting_rules: targetingRules
    };
  }
}

/**
 * 降级 Provider：未配置 LD 时使用
 * 所有方法返回空数组/null，保证系统优雅降级
 */
@Injectable()
export class NoOpFeatureFlagProvider implements FeatureFlagProvider {
  private readonly logger = new Logger(NoOpFeatureFlagProvider.name);

  async initialize(): Promise<void> {
    this.logger.verbose("NoOp Feature Flag Provider 已就绪（未配置 LaunchDarkly）");
  }

  async listFlags(_projectKey: string): Promise<FeatureFlagState[]> {
    return [];
  }

  async getFlagState(_flagKey: string): Promise<FeatureFlagState | null> {
    return null;
  }

  async close(): Promise<void> {
    // no-op
  }
}
