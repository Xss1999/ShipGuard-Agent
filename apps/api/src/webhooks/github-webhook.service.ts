import { Inject, Injectable, Optional } from "@nestjs/common";
import { GITHUB_PROVIDER } from "@shipguard/shared";
import { stableId } from "../ids";
import { ANALYSIS_QUEUE, AnalysisQueue } from "../queues/analysis-queue.port";
import { ShipGuardStore } from "../persistence/shipguard-store.port";
import {
  mapInstallationCreatedPayload,
  mapPullRequestInstallationPayload,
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
  constructor(
    private readonly store: ShipGuardStore,
    @Optional()
    @Inject(ANALYSIS_QUEUE)
    private readonly queue?: AnalysisQueue
  ) {}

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
      const installation = mapPullRequestInstallationPayload(
        envelope.payload as Parameters<typeof mapPullRequestInstallationPayload>[0]
      );
      if (installation) {
        await this.store.syncInstallation(installation);
      }

      const mapped = mapPullRequestPayload(
        envelope.payload as Parameters<typeof mapPullRequestPayload>[0]
      );
      organizationId = mapped.organization.id;
      const syncResult = await this.store.syncPullRequest(mapped);
      await this.queue?.enqueueAnalysisJob({
        analysis_job_id: syncResult.analysisJob.id,
        organization_id: syncResult.analysisJob.organizationId,
        repository_id: syncResult.analysisJob.repositoryId,
        pull_request_id: syncResult.analysisJob.pullRequestId,
        head_sha: syncResult.analysisJob.headSha ?? null
      });
      await this.store.appendAuditLog({
        organizationId,
        actorType: "github",
        action: syncResult.analysisJobCreated
          ? "analysis_job.created"
          : "analysis_job.reused",
        resourceType: "analysis_job",
        resourceId: syncResult.analysisJob.id,
        metadata: {
          delivery_id: envelope.deliveryId,
          head_sha: syncResult.analysisJob.headSha,
          superseded_job_ids: syncResult.supersededJobIds
        }
      });
    }

    await this.store.markWebhookProcessed(envelope.deliveryId);
    return { duplicate: false, processed: organizationId !== null };
  }
}

