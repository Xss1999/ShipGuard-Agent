import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAlphaMaintainer, parseAlphaMaintainers } from "./maintainer";

describe("Alpha maintainer access", () => {
  it("allows configured maintainer logins case-insensitively", () => {
    const maintainers = parseAlphaMaintainers("test-user, alice ");

    assert.equal(isAlphaMaintainer("test-user", maintainers, "production"), true);
    assert.equal(isAlphaMaintainer("Alice", maintainers, "production"), true);
    assert.equal(isAlphaMaintainer("mallory", maintainers, "production"), false);
  });

  it("fails closed in production when maintainers are not configured", () => {
    const maintainers = parseAlphaMaintainers("");

    assert.equal(isAlphaMaintainer("test-user", maintainers, "production"), false);
  });

  it("keeps local development usable with an empty maintainer list", () => {
    const maintainers = parseAlphaMaintainers("");

    assert.equal(isAlphaMaintainer("local-user", maintainers, "test"), true);
  });
});
