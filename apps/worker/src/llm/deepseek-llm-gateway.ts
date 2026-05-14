import {
  LlmCompletionRequest,
  LlmGateway,
  LlmGatewayError,
  LlmUsage
} from "./llm-gateway";

export { LlmGatewayError };

export interface DeepSeekLlmGatewayConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export class DeepSeekLlmGateway implements LlmGateway {
  /** 最近一次 LLM 调用的 token 消耗记录 */
  private lastUsage?: LlmUsage;

  constructor(
    private readonly config: DeepSeekLlmGatewayConfig = configFromEnv(),
    private readonly fetcher: FetchLike = fetch
  ) {}

  async completeJson(request: LlmCompletionRequest): Promise<unknown> {
    const maxTokens = request.max_tokens ?? defaultMaxTokens();

    let response: Response;
    try {
      response = await this.fetcher(this.endpoint(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: this.config.model,
          response_format: { type: "json_object" },
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user }
          ],
          temperature: 0.1
        })
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "LLM request failed";
      throw new LlmGatewayError("llm_network_error", message, true);
    }

    if (!response.ok) {
      throw new LlmGatewayError(
        errorCodeForStatus(response.status),
        `LLM request failed with status ${response.status}`,
        response.status === 429 || response.status >= 500
      );
    }

    const responseBody = await parseJsonResponse(response);
    this.lastUsage = extractUsage(responseBody, request);
    const content = extractMessageContent(responseBody);
    return parseJsonContent(content);
  }

  /** 获取最近一次 LLM 调用的 token 消耗 */
  getLastUsage(): LlmUsage | undefined {
    return this.lastUsage;
  }

  modelInfo(): Record<string, unknown> {
    return {
      provider: "deepseek",
      interface: "openai_compatible",
      base_url: this.config.baseUrl,
      model: this.config.model
    };
  }

  private endpoint(): string {
    return `${this.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  }
}

function configFromEnv(): DeepSeekLlmGatewayConfig {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is required");
  }
  return {
    apiKey,
    baseUrl: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
    model: process.env.DEEPSEEK_MODEL ?? "deepseek-v4-flash"
  };
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new LlmGatewayError("llm_invalid_response", "LLM response is not JSON", true);
  }
}

function extractMessageContent(responseBody: unknown): string {
  if (
    typeof responseBody !== "object" ||
    responseBody === null ||
    !("choices" in responseBody) ||
    !Array.isArray((responseBody as { choices?: unknown }).choices)
  ) {
    throw new LlmGatewayError("llm_invalid_response", "LLM choices are missing", true);
  }

  const firstChoice = (responseBody as { choices: unknown[] }).choices[0];
  if (
    typeof firstChoice !== "object" ||
    firstChoice === null ||
    !("message" in firstChoice)
  ) {
    throw new LlmGatewayError("llm_invalid_response", "LLM message is missing", true);
  }

  const message = (firstChoice as { message?: unknown }).message;
  if (
    typeof message !== "object" ||
    message === null ||
    !("content" in message) ||
    typeof (message as { content?: unknown }).content !== "string"
  ) {
    throw new LlmGatewayError("llm_invalid_response", "LLM content is missing", true);
  }

  return (message as { content: string }).content;
}

function parseJsonContent(content: string): unknown {
  try {
    return JSON.parse(stripJsonFence(content));
  } catch {
    throw new LlmGatewayError("llm_invalid_json", "LLM content is not valid JSON", true);
  }
}

function stripJsonFence(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }

  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function errorCodeForStatus(status: number): string {
  if (status === 401 || status === 403) {
    return "llm_unauthorized";
  }
  if (status === 429) {
    return "llm_rate_limited";
  }
  if (status >= 500) {
    return "llm_provider_unavailable";
  }
  return "llm_provider_error";
}

/**
 * 从 LLM API 响应中提取 token 消耗信息。
 * 如果响应包含 usage 字段则直接使用，否则基于文本长度估算。
 */
function extractUsage(
  responseBody: unknown,
  request: LlmCompletionRequest
): LlmUsage {
  // 尝试从 API 响应中提取 usage 字段（OpenAI 兼容格式）
  if (
    typeof responseBody === "object" &&
    responseBody !== null &&
    "usage" in responseBody
  ) {
    const raw = (responseBody as { usage?: unknown }).usage;
    if (typeof raw === "object" && raw !== null) {
      const u = raw as Record<string, unknown>;
      const prompt = typeof u.prompt_tokens === "number" ? u.prompt_tokens : 0;
      const completion = typeof u.completion_tokens === "number" ? u.completion_tokens : 0;
      const total = typeof u.total_tokens === "number" ? u.total_tokens : prompt + completion;
      if (prompt > 0 || completion > 0) {
        return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: total };
      }
    }
  }

  // usage 字段缺失时，基于文本长度粗略估算（~4 字符/token）
  const promptChars = request.system.length + request.user.length;
  const promptTokens = Math.ceil(promptChars / 4);

  // 从响应中提取 completion 文本长度
  let completionTokens = 0;
  try {
    const content = extractMessageContent(responseBody);
    completionTokens = Math.ceil(content.length / 4);
  } catch {
    // 如果提取内容失败，completion 按 0 算
  }

  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens
  };
}

/** 默认单次调用最大 token 数，可通过 LLM_MAX_TOKENS 环境变量覆盖 */
function defaultMaxTokens(): number {
  const env = process.env.LLM_MAX_TOKENS;
  if (env) {
    const parsed = parseInt(env, 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 4096;
}
