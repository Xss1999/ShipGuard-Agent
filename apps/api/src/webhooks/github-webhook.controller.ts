import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  Req,
  UnauthorizedException
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import { ANALYSIS_QUEUE, AnalysisQueue } from "../queues/analysis-queue.port";
import { verifyGitHubWebhookSignature } from "./github-signature";
import { GitHubWebhookService } from "./github-webhook.service";

type RawBodyRequest = Request & { rawBody?: Buffer };

@Controller("/webhooks/github")
export class GitHubWebhookController {
  private readonly service: GitHubWebhookService;

  constructor(
    @Inject(SHIPGUARD_STORE) store: ShipGuardStore,
    @Inject(ANALYSIS_QUEUE) queue: AnalysisQueue,
    @Inject("GITHUB_WEBHOOK_SECRET") private readonly webhookSecret: string
  ) {
    this.service = new GitHubWebhookService(store, queue);
  }

  @Post()
  async receive(
    @Req() request: RawBodyRequest,
    @Body() body: unknown,
    @Headers("x-github-event") eventType: string,
    @Headers("x-github-delivery") deliveryId: string,
    @Headers("x-hub-signature-256") signature: string | undefined
  ): Promise<unknown> {
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    const valid = verifyGitHubWebhookSignature({
      rawBody,
      secret: this.webhookSecret,
      signatureHeader: signature
    });

    if (!valid) {
      throw new UnauthorizedException("Invalid GitHub webhook signature");
    }

    await this.service.handle({
      eventType,
      deliveryId,
      action: readAction(body),
      payload: body
    });

    return apiOk(
      {
        received: true,
        delivery_id: deliveryId
      },
      request
    );
  }
}

function readAction(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("action" in body)) {
    return null;
  }
  const action = (body as { action?: unknown }).action;
  return typeof action === "string" ? action : null;
}

