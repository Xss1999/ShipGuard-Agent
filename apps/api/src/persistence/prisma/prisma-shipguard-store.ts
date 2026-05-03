import { Injectable } from "@nestjs/common";
import { stableId } from "../../ids";
import {
  AuditLogRecord,
  InstallationSyncInput,
  PullRequestSyncInput,
  RepositoryRecord,
  ShipGuardStore,
  WebhookEventRecord
} from "../shipguard-store.port";
import { PrismaService } from "./prisma.service";

@Injectable()
export class PrismaShipGuardStore implements ShipGuardStore {
  constructor(private readonly prisma: PrismaService) {}

  async createWebhookEventIfNew(
    event: WebhookEventRecord
  ): Promise<{ created: boolean; event: WebhookEventRecord }> {
    const existing = await (this.prisma as any).webhookEvent.findUnique({
      where: { deliveryId: event.deliveryId }
    });
    if (existing) {
      return { created: false, event };
    }

    await (this.prisma as any).webhookEvent.create({
      data: {
        id: event.id,
        organizationId: event.organizationId ?? null,
        provider: event.provider,
        deliveryId: event.deliveryId,
        eventType: event.eventType,
        action: event.action ?? null,
        payload: event.payload as object,
        error: event.error ?? null
      }
    });
    return { created: true, event };
  }

  async markWebhookProcessed(deliveryId: string): Promise<void> {
    await (this.prisma as any).webhookEvent.update({
      where: { deliveryId },
      data: { processedAt: new Date() }
    });
  }

  async syncInstallation(input: InstallationSyncInput): Promise<void> {
    await (this.prisma as any).organization.upsert({
      where: { id: input.organization.id },
      create: {
        id: input.organization.id,
        name: input.organization.name,
        slug: input.organization.slug,
        plan: input.organization.plan ?? "free"
      },
      update: {
        name: input.organization.name,
        slug: input.organization.slug
      }
    });

    await (this.prisma as any).githubInstallation.upsert({
      where: {
        providerInstallationId: BigInt(input.installation.providerInstallationId)
      },
      create: {
        id: input.installation.id,
        organizationId: input.installation.organizationId,
        providerInstallationId: BigInt(input.installation.providerInstallationId),
        accountLogin: input.installation.accountLogin,
        accountType: input.installation.accountType,
        permissions: input.installation.permissions,
        repositorySelection: input.installation.repositorySelection
      },
      update: {
        accountLogin: input.installation.accountLogin,
        accountType: input.installation.accountType,
        permissions: input.installation.permissions,
        repositorySelection: input.installation.repositorySelection,
        suspendedAt: null
      }
    });

    for (const repository of input.repositories) {
      await this.upsertRepository(repository);
    }
  }

  async disableInstallation(providerInstallationId: number): Promise<void> {
    await (this.prisma as any).githubInstallation.updateMany({
      where: { providerInstallationId: BigInt(providerInstallationId) },
      data: { suspendedAt: new Date() }
    });
  }

  async syncPullRequest(input: PullRequestSyncInput): Promise<void> {
    await (this.prisma as any).organization.upsert({
      where: { id: input.organization.id },
      create: {
        id: input.organization.id,
        name: input.organization.name,
        slug: input.organization.slug,
        plan: "free"
      },
      update: {
        name: input.organization.name,
        slug: input.organization.slug
      }
    });
    await this.upsertRepository(input.repository);

    await (this.prisma as any).pullRequest.upsert({
      where: {
        repositoryId_number: {
          repositoryId: input.pullRequest.repositoryId,
          number: input.pullRequest.number
        }
      },
      create: this.toPullRequestData(input.pullRequest),
      update: this.toPullRequestData(input.pullRequest)
    });

    await (this.prisma as any).analysisJob.upsert({
      where: { id: input.analysisJob.id },
      create: {
        id: input.analysisJob.id,
        organizationId: input.analysisJob.organizationId,
        repositoryId: input.analysisJob.repositoryId,
        pullRequestId: input.analysisJob.pullRequestId,
        triggerType: input.analysisJob.triggerType,
        triggerRef: input.analysisJob.triggerRef,
        mode: input.analysisJob.mode,
        status: input.analysisJob.status,
        priority: input.analysisJob.priority,
        headSha: input.analysisJob.headSha,
        retryCount: input.analysisJob.retryCount
      },
      update: {
        status: input.analysisJob.status,
        triggerRef: input.analysisJob.triggerRef,
        headSha: input.analysisJob.headSha
      }
    });
  }

  async appendAuditLog(record: AuditLogRecord): Promise<void> {
    await (this.prisma as any).auditLog.create({
      data: {
        id: stableId("audit", `${record.action}_${Date.now()}`),
        organizationId: record.organizationId ?? null,
        actorType: record.actorType,
        action: record.action,
        resourceType: record.resourceType,
        resourceId: record.resourceId ?? null,
        metadata: record.metadata ?? {}
      }
    });
  }

  async listOrganizations(): Promise<any[]> {
    return (this.prisma as any).organization.findMany({
      where: { deletedAt: null },
      orderBy: { slug: "asc" }
    });
  }

  async listRepositoriesByOrganization(
    organizationId: string
  ): Promise<RepositoryRecord[]> {
    const repositories = await (this.prisma as any).repository.findMany({
      where: { organizationId, isActive: true },
      orderBy: { fullName: "asc" }
    });
    return repositories.map((repository: any) => ({
      id: repository.id,
      organizationId: repository.organizationId,
      githubInstallationId: repository.githubInstallationId,
      provider: repository.provider,
      providerRepoId: Number(repository.providerRepoId),
      owner: repository.owner,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      primaryLanguage: repository.primaryLanguage,
      isActive: repository.isActive
    }));
  }

  private async upsertRepository(repository: RepositoryRecord): Promise<void> {
    await (this.prisma as any).repository.upsert({
      where: {
        provider_providerRepoId: {
          provider: repository.provider,
          providerRepoId: BigInt(repository.providerRepoId)
        }
      },
      create: {
        id: repository.id,
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        provider: repository.provider,
        providerRepoId: BigInt(repository.providerRepoId),
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        primaryLanguage: repository.primaryLanguage,
        isActive: repository.isActive
      },
      update: {
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        primaryLanguage: repository.primaryLanguage,
        isActive: repository.isActive
      }
    });
  }

  private toPullRequestData(pullRequest: PullRequestSyncInput["pullRequest"]) {
    return {
      id: pullRequest.id,
      organizationId: pullRequest.organizationId,
      repositoryId: pullRequest.repositoryId,
      provider: pullRequest.provider,
      providerPrId: BigInt(pullRequest.providerPrId),
      number: pullRequest.number,
      title: pullRequest.title,
      description: pullRequest.description,
      authorLogin: pullRequest.authorLogin,
      state: pullRequest.state,
      baseBranch: pullRequest.baseBranch,
      headBranch: pullRequest.headBranch,
      baseSha: pullRequest.baseSha,
      headSha: pullRequest.headSha,
      changedFilesCount: pullRequest.changedFilesCount,
      additions: pullRequest.additions,
      deletions: pullRequest.deletions,
      openedAt: pullRequest.openedAt,
      closedAt: pullRequest.closedAt,
      mergedAt: pullRequest.mergedAt
    };
  }
}

