import { LlmUsage } from "../llm/llm-gateway";

/** CostTracker 统计摘要 */
export interface CostTrackerSummary {
  total_tokens: number;
  budget: number;
  over_budget: boolean;
  calls_made: number;
}

/**
 * 每 PR 分析任务的 token 预算追踪器。
 * 预算通过 PER_PR_TOKEN_BUDGET 环境变量配置，默认 100,000 tokens。
 */
export class CostTracker {
  private totalTokens = 0;
  private _callsMade = 0;
  private readonly budget: number;

  constructor(budget?: number) {
    this.budget = budget ?? defaultBudget();
  }

  /**
   * 记录一次 LLM 调用的 token 消耗。
   * @returns 是否仍在预算范围内（true = 未超预算）
   */
  addUsage(usage: LlmUsage): boolean {
    this.totalTokens += usage.total_tokens;
    this._callsMade++;
    return !this.isOverBudget();
  }

  /** 当前是否已超出 token 预算 */
  isOverBudget(): boolean {
    return this.totalTokens >= this.budget;
  }

  /** 已消耗的总 token 数 */
  getTotalTokens(): number {
    return this.totalTokens;
  }

  /** 剩余可用的 token 预算 */
  getRemainingBudget(): number {
    return Math.max(0, this.budget - this.totalTokens);
  }

  /** 返回 cost tracker 统计摘要 */
  getSummary(): CostTrackerSummary {
    return {
      total_tokens: this.totalTokens,
      budget: this.budget,
      over_budget: this.isOverBudget(),
      calls_made: this._callsMade
    };
  }
}

/** 从环境变量 PER_PR_TOKEN_BUDGET 读取预算，默认 100,000 */
function defaultBudget(): number {
  const env = process.env.PER_PR_TOKEN_BUDGET;
  if (env) {
    const parsed = parseInt(env, 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 100_000;
}
