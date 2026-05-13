import { OpenCodeAdapter, OpenCodeRunResult } from "./ports";
import { logger } from "./structured-logger";

/**
 * Agent Adapter 接口 — 所有 Agent 类型必须实现此接口
 * 兼容现有 OpenCodeAdapter 接口
 */
export interface AgentAdapter extends OpenCodeAdapter {
  /** Agent 唯一名称，用于路由 */
  readonly name: string;
}

/**
 * Agent 注册表 — 管理所有可用的 Agent Adapter
 * 根据 task 的 provider 字段选择对应的 adapter
 */
export class AgentRegistry {
  private readonly adapters = new Map<string, AgentAdapter>();
  private defaultAdapter: AgentAdapter | null = null;

  /**
   * 注册一个 agent adapter
   */
  register(adapter: AgentAdapter): void {
    this.adapters.set(adapter.name, adapter);
    if (this.adapters.size === 1) {
      this.defaultAdapter = adapter;
    }
    logger.info("AgentRegistry", `Registered adapter: ${adapter.name}`);
  }

  /**
   * 设置默认 adapter（当 provider 不匹配时使用）
   */
  setDefault(adapter: AgentAdapter): void {
    this.defaultAdapter = adapter;
    if (!this.adapters.has(adapter.name)) {
      this.adapters.set(adapter.name, adapter);
    }
  }

  /**
   * 根据 provider 名称获取对应的 adapter
   * 如果找不到，返回默认 adapter
   */
  get(provider: string): AgentAdapter {
    const adapter = this.adapters.get(provider);
    if (adapter) {
      return adapter;
    }
    if (this.defaultAdapter) {
      logger.warn("AgentRegistry", `No adapter for provider "${provider}", using default: ${this.defaultAdapter.name}`);
      return this.defaultAdapter;
    }
    throw new Error(`No agent adapter registered for provider "${provider}" and no default set`);
  }

  /**
   * 列出所有已注册的 adapter 名称
   */
  list(): string[] {
    return [...this.adapters.keys()];
  }

  /**
   * 检查指定 provider 是否已注册
   */
  has(provider: string): boolean {
    return this.adapters.has(provider);
  }
}
