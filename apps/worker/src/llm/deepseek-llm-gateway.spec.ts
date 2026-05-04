import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DeepSeekLlmGateway,
  LlmGatewayError
} from "./deepseek-llm-gateway";

describe("DeepSeekLlmGateway", () => {
  it("calls the OpenAI-compatible chat completions endpoint and parses JSON", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const gateway = new DeepSeekLlmGateway(
      {
        apiKey: "test-key",
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-v4-flash"
      },
      async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "Adds a billing cycle",
                    risk_level: "low"
                  })
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
    );

    const result = await gateway.completeJson({
      name: "summary",
      system: "Return JSON only.",
      user: "Summarize the PR."
    });

    assert.deepEqual(result, {
      summary: "Adds a billing cycle",
      risk_level: "low"
    });
    assert.equal(
      calls[0]?.url,
      "https://api.deepseek.com/v1/chat/completions"
    );
    assert.equal(calls[0]?.init.method, "POST");
    assert.equal(
      (calls[0]?.init.headers as Record<string, string>).Authorization,
      "Bearer test-key"
    );
    const body = JSON.parse(String(calls[0]?.init.body));
    assert.equal(body.model, "deepseek-v4-flash");
    assert.equal(body.response_format.type, "json_object");
  });

  it("treats malformed JSON content as retryable schema failure", async () => {
    const gateway = new DeepSeekLlmGateway(
      {
        apiKey: "test-key",
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-v4-flash"
      },
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "not-json" } }]
          }),
          { status: 200 }
        )
    );

    await assert.rejects(
      () =>
        gateway.completeJson({
          name: "summary",
          system: "Return JSON only.",
          user: "Summarize the PR."
        }),
      (error: unknown) =>
        error instanceof LlmGatewayError &&
        error.code === "llm_invalid_json" &&
        error.retryable
    );
  });
});
