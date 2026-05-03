import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyGitHubWebhookSignature } from "./github-signature";

describe("verifyGitHubWebhookSignature", () => {
  it("accepts a valid GitHub sha256 signature", () => {
    const rawBody = Buffer.from(JSON.stringify({ action: "opened" }));
    const digest = createHmac("sha256", "shipguard_secret")
      .update(rawBody)
      .digest("hex");

    assert.equal(
      verifyGitHubWebhookSignature({
        rawBody,
        secret: "shipguard_secret",
        signatureHeader: `sha256=${digest}`
      }),
      true
    );
  });

  it("rejects a mismatched GitHub sha256 signature", () => {
    assert.equal(
      verifyGitHubWebhookSignature({
        rawBody: Buffer.from("{}"),
        secret: "shipguard_secret",
        signatureHeader: "sha256=not-the-digest"
      }),
      false
    );
  });
});
