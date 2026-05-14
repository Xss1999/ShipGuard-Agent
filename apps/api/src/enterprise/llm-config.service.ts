import { Injectable, Logger, Inject } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  LLMProviderConfig,
  CreateLLMConfigRequest,
  LLMProviderInfo,
  LLM_PROVIDERS
} from "./enterprise-models";

// ============================================================
// LLM 配置服务 — BYO 模型管理
// ============================================================
// 允许组织配置自定义 LLM 提供商（OpenAI、Anthropic、DeepSeek、自定义）。

@Injectable()
export class LlmConfigService {
  private readonly logger = new Logger(LlmConfigService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 配置组织的 LLM 提供商
   * @param orgId 组织 ID
   * @param config LLM 配置请求
   */
  async configureLLMProvider(
    orgId: string,
    config: CreateLLMConfigRequest
  ): Promise<LLMProviderConfig> {
    this.logger.log(`[configureLLMProvider] 为组织 ${orgId} 配置 LLM: ${config.providerName}`);

    // 验证提供商合法性
    const provider = LLM_PROVIDERS.find((p) => p.providerName === config.providerName);
    if (!provider) {
      throw new Error(`不支持的 LLM 提供商: ${config.providerName}`);
    }

    // 验证配置
    this.validateLLMConfig(config);

    const now = new Date().toISOString();
    const id = `llm_${orgId}_${Date.now()}`;

    // API Key 需要加密存储（生产环境需使用加密服务）
    const encryptedApiKey = this.encryptApiKey(config.apiKey);

    const llmConfig: LLMProviderConfig = {
      id,
      orgId,
      providerName: config.providerName,
      apiKey: encryptedApiKey,
      baseUrl: config.baseUrl || provider.defaultBaseUrl,
      modelName: config.modelName || provider.defaultModels[0] || "",
      enabled: config.enabled ?? true,
      createdAt: now,
      updatedAt: now
    };

    // 持久化配置
    await this.store.saveLLMProviderConfig({
      id,
      orgId,
      providerName: config.providerName,
      apiKey: encryptedApiKey,
      baseUrl: config.baseUrl || provider.defaultBaseUrl,
      modelName: config.modelName || provider.defaultModels[0] || "",
      enabled: config.enabled ?? true
    });

    // 追加审计日志
    await this.store.appendAuditLog({
      organizationId: orgId,
      actorType: "user",
      action: "llm.configured",
      resourceType: "llm_config",
      resourceId: id,
      metadata: { providerName: config.providerName, modelName: config.modelName }
    });

    // 返回时脱敏 API Key
    return {
      ...llmConfig,
      apiKey: this.maskApiKey(config.apiKey)
    };
  }

  /**
   * 获取组织的 LLM 配置
   * @param orgId 组织 ID
   */
  async getLLMConfig(orgId: string): Promise<LLMProviderConfig | null> {
    const configs = await this.store.getLLMProviderConfigs(orgId);
    const record = configs.find(c => c.enabled);
    if (!record) {
      return null;
    }
    return this.toProviderConfig(record);
  }

  /**
   * 更新 LLM 配置
   * @param configId 配置 ID
   * @param updates 更新内容
   */
  async updateLLMConfig(
    configId: string,
    updates: Partial<CreateLLMConfigRequest>
  ): Promise<LLMProviderConfig | null> {
    this.logger.log(`[updateLLMConfig] 更新 LLM 配置: ${configId}`);

    // 从 configId 解析 orgId：格式为 llm_<orgId>_<timestamp>
    const orgId = this.extractOrgIdFromConfigId(configId);

    const configs = await this.store.getLLMProviderConfigs(orgId);
    const existing = configs.find(c => c.id === configId);
    if (!existing) {
      this.logger.warn(`[updateLLMConfig] 未找到配置: ${configId}`);
      return null;
    }

    // 合并更新
    const updated: LLMProviderConfig = {
      ...this.toProviderConfig(existing),
      ...updates,
      // 如果更新了 apiKey 或 baseUrl，使用新值；否则保留原值
      apiKey: updates.apiKey
        ? this.encryptApiKey(updates.apiKey)
        : existing.apiKey,
      baseUrl: updates.baseUrl ?? existing.baseUrl,
      modelName: updates.modelName ?? existing.modelName,
      enabled: updates.enabled ?? existing.enabled,
      updatedAt: new Date().toISOString()
    };

    // 持久化
    await this.store.saveLLMProviderConfig({
      id: configId,
      orgId,
      providerName: updated.providerName,
      apiKey: updated.apiKey,
      baseUrl: updated.baseUrl,
      modelName: updated.modelName,
      enabled: updated.enabled
    });

    // 返回脱敏配置
    return {
      ...updated,
      apiKey: this.maskApiKey(updates.apiKey ? this.decryptApiKey(updates.apiKey) : "")
    };
  }

  /**
   * 获取所有支持的 LLM 提供商列表
   */
  listAvailableProviders(): LLMProviderInfo[] {
    return LLM_PROVIDERS;
  }

  /**
   * 测试 LLM 连接
   * 发送一个简单的请求验证 API Key 和 Base URL 是否有效
   * @param config LLM 配置
   * @returns 测试结果
   */
  async testConnection(config: CreateLLMConfigRequest): Promise<{ success: boolean; message: string; latencyMs?: number }> {
    this.logger.log(`[testConnection] 测试连接: provider=${config.providerName}`);

    const provider = LLM_PROVIDERS.find((p) => p.providerName === config.providerName);
    const baseUrl = config.baseUrl || provider?.defaultBaseUrl || "";

    if (!baseUrl) {
      return { success: false, message: "未配置 API Base URL" };
    }

    const startTime = Date.now();

    try {
      // 构造测试请求：获取模型列表
      const testUrl = `${baseUrl}${baseUrl.endsWith("/") ? "" : "/"}models`;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${config.apiKey}`
      };

      this.logger.debug(`[testConnection] 发送测试请求: ${testUrl}`);

      // 发送测试请求：获取模型列表
      const response = await fetch(testUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000)
      });

      const latencyMs = Date.now() - startTime;

      if (response.ok) {
        return { success: true, message: "连接成功", latencyMs };
      }
      return { success: false, message: `连接失败: HTTP ${response.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : "连接失败";
      this.logger.error(`[testConnection] 连接测试失败: ${message}`);
      return { success: false, message };
    }
  }

  /**
   * 脱敏 API Key 用于展示
   * 仅显示前后各 4 个字符，中间用星号替换
   * @param apiKey 原始 API Key
   */
  maskApiKey(apiKey: string): string {
    if (apiKey.length <= 8) {
      return apiKey.slice(0, 4) + "****";
    }
    return apiKey.slice(0, 4) + "*".repeat(Math.min(apiKey.length - 8, 12)) + apiKey.slice(-4);
  }

  /**
   * 获取解密后的 API Key
   * 仅用于发送给 LLM API 的内部调用
   * @param encryptedKey 加密后的 API Key
   */
  decryptApiKey(encryptedKey: string): string {
    // 生产环境需实现真正的解密逻辑
    return this.decryptApiKeyInternal(encryptedKey);
  }

  // ============================================================
  // 私有辅助方法
  // ============================================================

  /** 将存储记录转换为服务模型 */
  private toProviderConfig(record: { id: string; orgId: string; providerName: string; apiKey: string; baseUrl: string; modelName: string; enabled: boolean; createdAt: Date | string; updatedAt: Date | string }): LLMProviderConfig {
    return {
      id: record.id,
      orgId: record.orgId,
      providerName: record.providerName,
      apiKey: this.maskApiKey(this.decryptApiKey(record.apiKey)),
      baseUrl: record.baseUrl,
      modelName: record.modelName,
      enabled: record.enabled,
      createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
      updatedAt: record.updatedAt instanceof Date ? record.updatedAt.toISOString() : record.updatedAt
    };
  }

  /** 从 configId 提取 orgId：格式 llm_<orgId>_<timestamp> */
  private extractOrgIdFromConfigId(configId: string): string {
    const prefix = "llm_";
    if (!configId.startsWith(prefix)) {
      throw new Error(`无效的 LLM 配置 ID 格式: ${configId}`);
    }
    const rest = configId.slice(prefix.length);
    const lastUnderscore = rest.lastIndexOf("_");
    if (lastUnderscore < 0) {
      throw new Error(`无法从配置 ID 解析 orgId: ${configId}`);
    }
    return rest.slice(0, lastUnderscore);
  }

  /** 验证 LLM 配置 */
  private validateLLMConfig(config: CreateLLMConfigRequest): void {
    if (!config.providerName || config.providerName.trim().length === 0) {
      throw new Error("LLM 提供商名称不能为空");
    }

    if (!config.apiKey || config.apiKey.trim().length === 0) {
      throw new Error("API Key 不能为空");
    }

    if (!config.baseUrl || config.baseUrl.trim().length === 0) {
      throw new Error("API Base URL 不能为空");
    }

    // 验证 URL 格式
    try {
      new URL(config.baseUrl);
    } catch {
      throw new Error(`无效的 API Base URL: ${config.baseUrl}`);
    }
  }

  /** API Key 加密（占位实现，生产环境需使用强加密） */
  private encryptApiKey(apiKey: string): string {
    // TODO: 生产环境使用 AES-256-GCM 或 KMS 加密
    // 此处做简单混淆，仅用于占位
    return Buffer.from(apiKey).toString("base64");
  }

  /** API Key 解密（占位实现） */
  private decryptApiKeyInternal(encryptedKey: string): string {
    // TODO: 生产环境使用对应解密逻辑
    try {
      return Buffer.from(encryptedKey, "base64").toString("utf-8");
    } catch {
      return encryptedKey;
    }
  }
}
