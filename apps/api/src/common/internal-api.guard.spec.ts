import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getConfiguredInternalApiToken,
  isValidInternalApiToken
} from "./internal-api.guard";

describe("internal API token guard helpers", () => {
  it("accepts the configured internal token and rejects missing or wrong values", () => {
    assert.equal(isValidInternalApiToken("shipguard_secret", "shipguard_secret"), true);
    assert.equal(isValidInternalApiToken(undefined, "shipguard_secret"), false);
    assert.equal(isValidInternalApiToken("wrong", "shipguard_secret"), false);
  });

  it("uses a test token outside production and fails closed in production without configuration", () => {
    assert.equal(getConfiguredInternalApiToken("development", undefined), "test_internal_token");
    assert.equal(getConfiguredInternalApiToken("production", undefined), "");
    assert.equal(getConfiguredInternalApiToken("production", "configured"), "configured");
  });
});
