import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { LinearWebhookService } from "./linear-webhook.service";

type RawBodyRequest = Request & { rawBody?: Buffer };

@Controller("/webhooks/linear")
export class LinearWebhookController {
  constructor(
    private readonly service: LinearWebhookService,
    @Inject("LINEAR_WEBHOOK_SECRET")
    private readonly webhookSecret: string
  ) {}

  @Post()
  async receive(
    @Req() request: RawBodyRequest,
    @Body() body: unknown,
    @Headers("linear-webhook-signature") signature: string | undefined,
    @Headers("linear-delivery") deliveryId: string | undefined
  ): Promise<unknown> {
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));

    // 验证 HMAC-SHA256 签名
    const valid = verifyLinearWebhookSignature({
      rawBody,
      secret: this.webhookSecret,
      signatureHeader: signature,
    });

    if (!valid) {
      throw new UnauthorizedException("Invalid Linear webhook signature");
    }

    const payload = body as Record<string, unknown>;
    const eventType = typeof payload.type === "string" ? payload.type : "unknown";
    const action =
      typeof payload.action === "string" ? payload.action : null;

    await this.service.handle({
      deliveryId: deliveryId ?? `linear_${Date.now()}`,
      eventType,
      action,
      payload,
    });

    return apiOk(
      {
        received: true,
        delivery_id: deliveryId,
      },
      request
    );
  }
}

import { createHmac, timingSafeEqual } from "node:crypto";

interface VerifyLinearWebhookSignatureInput {
  rawBody: Buffer;
  secret: string;
  signatureHeader?: string;
}

/** 验证 Linear webhook 的 HMAC-SHA256 签名 */
export function verifyLinearWebhookSignature({
  rawBody,
  secret,
  signatureHeader,
}: VerifyLinearWebhookSignatureInput): boolean {
  if (!secret || typeof signatureHeader !== "string") {
    return false;
  }

  const expectedDigest = createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const expected = Buffer.from(expectedDigest, "hex");
  const received = Buffer.from(signatureHeader, "hex");

  if (expected.length !== received.length) {
    return false;
  }

  return timingSafeEqual(expected, received);
}
