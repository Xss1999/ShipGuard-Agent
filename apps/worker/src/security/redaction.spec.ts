import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { redactSecrets, redactRecord, redactJsonStringify } from "./redaction";

const githubToken = "ghp_" + "abc123def456ghi789jkl012mno345pqr678stu";
const apiKey = "sk-" + "1234567890abcdef1234567890abcdef";
const nestedApiKey = "sk-" + "abcdef1234567890abcdef1234567890";
const privateKeyBlock = [
  "-----BEGIN " + "PRIVATE KEY-----",
  "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC",
  "-----END " + "PRIVATE KEY-----"
].join("\n");

describe("redactSecrets", () => {
  it("redacts GitHub tokens", () => {
    const result = redactSecrets(`token=${githubToken}`);
    assert.ok(result.includes("[REDACTED: GITHUB TOKEN]"));
    assert.ok(!result.includes("ghp_abc123"));
  });

  it("redacts private key PEM blocks", () => {
    const result = redactSecrets(privateKeyBlock);
    assert.ok(result.includes("[REDACTED: PRIVATE KEY]"));
    assert.ok(!result.includes("MIIEvQ"));
  });

  it("redacts OpenAI-style API keys", () => {
    const result = redactSecrets(`Authorization: Bearer ${apiKey}`);
    assert.ok(result.includes("[REDACTED: API KEY]"));
    assert.ok(!result.includes("sk-1234"));
  });

  it("redacts Bearer tokens", () => {
    const result = redactSecrets("Authorization: Bearer abcdef123456testTokenValue");
    assert.ok(result.includes("Bearer [REDACTED]"));
    assert.ok(!result.includes("testTokenValue"));
  });

  it("redacts DB connection URLs", () => {
    const result = redactSecrets("DATABASE_URL=postgresql://user:password123@localhost:5432/db");
    assert.ok(result.includes("postgresql://[REDACTED]:[REDACTED]@"));
    assert.ok(!result.includes("password123"));
  });

  it("redacts JWTs", () => {
    const result = redactSecrets("token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR");
    assert.ok(result.includes("[REDACTED: JWT]"));
  });

  it("redacts auth header values without leaking the secret", () => {
    const result = redactSecrets("Authorization: mysecret123");
    assert.ok(result.includes("Authorization: [REDACTED]"));
    assert.ok(!result.includes("mysecret123"));
  });

  it("redacts api key values without leaking the secret", () => {
    const result = redactSecrets("x-api-key: abc-secret-key-123");
    assert.ok(result.includes("x-api-key: [REDACTED]"));
    assert.ok(!result.includes("abc-secret-key-123"));
  });

  it("redacts password values without leaking the secret", () => {
    const result = redactSecrets("password: superSecret123!");
    assert.ok(result.includes("password: [REDACTED]"));
    assert.ok(!result.includes("superSecret123"));
  });

  it("redacts token values without leaking the secret", () => {
    const result = redactSecrets("token: abcdef1234567890");
    assert.ok(result.includes("token: [REDACTED]"));
    assert.ok(!result.includes("abcdef1234567890"));
  });

  it("passes through benign text unchanged", () => {
    const input = "This is a normal code comment about auth implementation.";
    assert.equal(redactSecrets(input), input);
  });

  it("redacts SSH keys", () => {
    const result = redactSecrets("ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC something@host");
    assert.ok(result.includes("[REDACTED: SSH KEY]"));
  });
});

describe("redactRecord", () => {
  it("recursively redacts strings in nested objects", () => {
    const input = {
      config: {
        api_key: nestedApiKey,
        url: "https://api.example.com"
      },
      safe: "normal value"
    };
    const result = redactRecord(input) as { config: { api_key: string; url: string }; safe: string };
    assert.ok(result.config.api_key.includes("[REDACTED: API KEY]"));
    assert.ok(!result.config.api_key.includes("sk-abc"));
    assert.equal(result.safe, "normal value");
    assert.equal(result.config.url, "https://api.example.com");
  });

  it("redacts strings inside arrays", () => {
    const input = {
      items: ["safe value", "x-api-key: secret123", { nested: "password: hunter2" }]
    };
    const result = redactRecord(input) as { items: unknown[] };
    const items = result.items as { nested?: string }[];
    assert.equal(items[0], "safe value");
    assert.ok((items[1] as string).includes("x-api-key: [REDACTED]"));
    assert.ok(!(items[1] as string).includes("secret123"));
    assert.ok(((items[2] as Record<string, unknown>).nested as string).includes("password: [REDACTED]"));
    assert.ok(!((items[2] as Record<string, unknown>).nested as string).includes("hunter2"));
  });

  it("redacts arrays of strings directly", () => {
    const result = redactRecord({ secrets: [githubToken, "safe"] });
    const secrets = result.secrets as string[];
    assert.ok(secrets[0].includes("[REDACTED: GITHUB TOKEN]"));
    assert.equal(secrets[1], "safe");
  });
});

describe("redactJsonStringify", () => {
  it("stringifies and redacts", () => {
    const result = redactJsonStringify({ token: githubToken });
    assert.ok(result.includes("[REDACTED: GITHUB TOKEN]"));
    assert.ok(!result.includes("ghp_abc123"));
  });
});
