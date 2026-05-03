import {
  AuditLogRecord,
  GitHubInstallationRecord,
  InstallationSyncInput,
  OrganizationRecord,
  PullRequestRecord,
  PullRequestSyncInput,
  RepositoryRecord,
  ShipGuardStore,
  WebhookEventRecord,
  AnalysisJobRecord
} from "../persistence/shipguard-store.port";

export class InMemoryShipGuardStore implements ShipGuardStore {
  readonly organizations: OrganizationRecord[] = [];
  readonly installations: GitHubInstallationRecord[] = [];
  readonly repositories: RepositoryRecord[] = [];
  readonly pullRequests: PullRequestRecord[] = [];
  readonly analysisJobs: AnalysisJobRecord[] = [];
  readonly webhookEvents: WebhookEventRecord[] = [];
  readonly auditLogs: AuditLogRecord[] = [];

  async createWebhookEventIfNew(
    event: WebhookEventRecord
  ): Promise<{ created: boolean; event: WebhookEventRecord }> {
    const existing = this.webhookEvents.find(
      (candidate) => candidate.deliveryId === event.deliveryId
    );
    if (existing) {
      return { created: false, event: existing };
    }
    this.webhookEvents.push(event);
    return { created: true, event };
  }

  async markWebhookProcessed(deliveryId: string): Promise<void> {
    const event = this.webhookEvents.find(
      (candidate) => candidate.deliveryId === deliveryId
    );
    if (event) {
      event.processedAt = new Date();
    }
  }

  async syncInstallation(input: InstallationSyncInput): Promise<void> {
    this.upsert(this.organizations, input.organization);
    this.upsert(this.installations, input.installation);
    for (const repository of input.repositories) {
      this.upsert(this.repositories, repository);
    }
  }

  async disableInstallation(providerInstallationId: number): Promise<void> {
    const installation = this.installations.find(
      (candidate) => candidate.providerInstallationId === providerInstallationId
    );
    if (installation) {
      installation.suspendedAt = new Date();
    }
  }

  async syncPullRequest(input: PullRequestSyncInput): Promise<void> {
    this.upsert(this.organizations, input.organization);
    this.upsert(this.repositories, input.repository);
    this.upsert(this.pullRequests, input.pullRequest);
    this.upsert(this.analysisJobs, input.analysisJob);
  }

  async appendAuditLog(record: AuditLogRecord): Promise<void> {
    this.auditLogs.push(record);
  }

  async listOrganizations(): Promise<OrganizationRecord[]> {
    return [...this.organizations].sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async listRepositoriesByOrganization(
    organizationId: string
  ): Promise<RepositoryRecord[]> {
    return this.repositories
      .filter((repository) => repository.organizationId === organizationId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  private upsert<T extends { id: string }>(collection: T[], record: T): void {
    const index = collection.findIndex((candidate) => candidate.id === record.id);
    if (index === -1) {
      collection.push(record);
      return;
    }
    collection[index] = { ...collection[index], ...record };
  }
}

