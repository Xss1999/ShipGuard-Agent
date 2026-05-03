import { createHmac, timingSafeEqual } from "node:crypto";

interface VerifyGitHubWebhookSignatureInput {
  rawBody: Buffer;
  secret: string;
  signatureHeader?: string | string[];
}

export function verifyGitHubWebhookSignature({
  rawBody,
  secret,
  signatureHeader
}: VerifyGitHubWebhookSignatureInput): boolean {
  if (!secret || typeof signatureHeader !== "string") {
    return false;
  }

  const [algorithm, receivedDigest] = signatureHeader.split("=");
  if (algorithm !== "sha256" || !receivedDigest) {
    return false;
  }

  const expectedDigest = createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const expected = Buffer.from(expectedDigest, "hex");
  const received = Buffer.from(receivedDigest, "hex");

  if (expected.length !== received.length) {
    return false;
  }

  return timingSafeEqual(expected, received);
}

