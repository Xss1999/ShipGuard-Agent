import type { FeatureFlagState } from "@shipguard/shared";

/**
 * Feature Flag Provider 接口
 * 封装与具体 Feature Flag SaaS（如 LaunchDarkly）的交互
 */
export const FEATURE_FLAG_PROVIDER = Symbol("FEATURE_FLAG_PROVIDER");

export interface FeatureFlagProvider {
  /** 初始化 provider（如创建 SDK client） */
  initialize(): Promise<void>;
  /** 列出项目下所有 flags */
  listFlags(projectKey: string): Promise<FeatureFlagState[]>;
  /** 获取单个 flag 状态 */
  getFlagState(flagKey: string): Promise<FeatureFlagState | null>;
  /** 关闭 provider */
  close(): Promise<void>;
}
