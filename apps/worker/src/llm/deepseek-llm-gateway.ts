import {
  LlmCompletionRequest,
  LlmGateway,
  LlmGatewayError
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
  constructor(
    private readonly config: DeepSeekLlmGatewayConfig = configFromEnv(),
    private readonly fetcher: FetchLike = fetch
  ) {}

  async completeJson(request: LlmCompletionRequest): Promise<unknown> {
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
    const content = extractMessageContent(responseBody);
    return parseJsonContent(content);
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
