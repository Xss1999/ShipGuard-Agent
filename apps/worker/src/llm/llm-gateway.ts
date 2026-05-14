/** LLM 调用 token 消耗记录 */
export interface LlmUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

/** LLM 完成请求（包含 token 控制参数） */
export interface LlmCompletionRequest {
  name: string;
  system: string;
  user: string;
  /** 单次调用最大输出 token 数（默认 4096，可通过 LLM_MAX_TOKENS 环境变量覆盖） */
  max_tokens?: number;
}

/** LLM 网关接口 */
export interface LlmGateway {
  completeJson(request: LlmCompletionRequest): Promise<unknown>;
  modelInfo?: () => Record<string, unknown>;
  /** 获取最近一次 LLM 调用的 token 消耗（可选实现） */
  getLastUsage?: () => LlmUsage | undefined;
}

export class LlmGatewayError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "LlmGatewayError";
  }
}
