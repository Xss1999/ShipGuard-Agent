import { Injectable } from "@nestjs/common";
import { GITHUB_PROVIDER } from "@shipguard/shared";
import { stableId } from "../ids";
import { ShipGuardStore } from "../persistence/shipguard-store.port";
import {
  mapInstallationCreatedPayload,
  mapPullRequestPayload
} from "./github-payload.mapper";

const ANALYZABLE_PULL_REQUEST_ACTIONS = new Set([
  "opened",
  "synchronize",
  "reopened",
  "ready_for_review"
]);

export interface GitHubWebhookEnvelope {
  eventType: string;
  deliveryId: string;
  action?: string | null;
  payload: unknown;
}

export interface GitHubWebhookResult {
  duplicate: boolean;
  processed: boolean;
}

@Injectable()
export class GitHubWebhookService {
  constructor(private readonly store: ShipGuardStore) {}

  async handle(envelope: GitHubWebhookEnvelope): Promise<GitHubWebhookResult> {
    const event = await this.store.createWebhookEventIfNew({
      id: stableId("wh", envelope.deliveryId),
      provider: GITHUB_PROVIDER,
      deliveryId: envelope.deliveryId,
      eventType: envelope.eventType,
      action: envelope.action ?? null,
      payload: envelope.payload
    });

    if (!event.created) {
      return { duplicate: true, processed: false };
    }

    let organizationId: string | null = null;
    if (envelope.eventType === "installation" && envelope.action === "created") {
      const mapped = mapInstallationCreatedPayload(
        envelope.payload as Parameters<typeof mapInstallationCreatedPayload>[0]
      );
      organizationId = mapped.organization.id;
      await this.store.syncInstallation(mapped);
      await this.store.appendAuditLog({
        organizationId,
        actorType: "github",
        action: "github_installation.created",
        resourceType: "github_installation",
        resourceId: mapped.installation.id,
        metadata: { delivery_id: envelope.deliveryId }
      });
    } else if (
      envelope.eventType === "installation" &&
      envelope.action === "deleted"
    ) {
      const payload = envelope.payload as { installation?: { id?: number } };
      if (payload.installation?.id) {
        await this.store.disableInstallation(payload.installation.id);
      }
    } else if (
      envelope.eventType === "pull_request" &&
      envelope.action &&
      ANALYZABLE_PULL_REQUEST_ACTIONS.has(envelope.action)
    ) {
      const mapped = mapPullRequestPayload(
        envelope.payload as Parameters<typeof mapPullRequestPayload>[0]
      );
      organizationId = mapped.organization.id;
      await this.store.syncPullRequest(mapped);
      await this.store.appendAuditLog({
        organizationId,
        actorType: "github",
        action: "analysis_job.created",
        resourceType: "analysis_job",
        resourceId: mapped.analysisJob.id,
        metadata: {
          delivery_id: envelope.deliveryId,
          head_sha: mapped.analysisJob.headSha
        }
      });
    }

    await this.store.markWebhookProcessed(envelope.deliveryId);
    return { duplicate: false, processed: organizationId !== null };
  }
}

