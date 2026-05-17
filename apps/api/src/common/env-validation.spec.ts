import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateEnvironment } from "./env-validation";

describe("validateEnvironment", () => {
  it("requires explicit CORS origins in production", () => {
    withEnv(
      {
        DATABASE_URL: "postgresql://dummy:dummy@localhost:5432/dummy",
        REDIS_URL: "redis://localhost:6379/0",
        SHIPGUARD_INTERNAL_API_TOKEN: "internal-token",
        GITHUB_WEBHOOK_SECRET: "webhook-secret",
        GITHUB_APP_ID: "12345",
        GITHUB_PRIVATE_KEY: "private-key-placeholder",
        SESSION_SECRET: "session-secret",
        SHIPGUARD_API_CORS_ORIGINS: ""
      },
      () => {
        assert.throws(
          () => validateEnvironment("production"),
          /SHIPGUARD_API_CORS_ORIGINS/
        );
      }
    );
  });

  it("allows development startup without explicit CORS origins", () => {
    withEnv(
      {
        DATABASE_URL: "postgresql://dummy:dummy@localhost:5432/dummy",
        REDIS_URL: "redis://localhost:6379/0",
        SHIPGUARD_API_CORS_ORIGINS: ""
      },
      () => {
        assert.doesNotThrow(() => validateEnvironment("development"));
      }
    );
  });
});

function withEnv(vars: Record<string, string>, fn: () => void): void {
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(vars)) {
    previous.set(key, process.env[key]);
    process.env[key] = vars[key];
  }
  try {
    fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}
