export interface LlmCompletionRequest {
  name: string;
  system: string;
  user: string;
}

export interface LlmGateway {
  completeJson(request: LlmCompletionRequest): Promise<unknown>;
  modelInfo?: () => Record<string, unknown>;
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
