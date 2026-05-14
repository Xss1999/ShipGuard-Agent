import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import {
  AnalysisReportRecord,
  AnalysisJobExecutionBundle,
  ChangeGraphRecord,
  GithubCheckRunRecord,
  PullRequestContextRecord,
  TeamMemoryForAnalysis,
  WorkerStore,
  EngineeringPlanRecord,
  RecentPrRecord,
  RepositoryRiskPathRecord
} from "./worker-store.port";

export class PrismaWorkerStore implements WorkerStore {
  private readonly prisma: PrismaClient;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for PrismaWorkerStore");
    }
    this.prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString })
    });
  }

  async connect(): Promise<void> {
    await this.prisma.$connect();
  }

  async disconnect(): Promise<void> {
    await this.prisma.$disconnect();
  }

  /** 启动时将所有 running 状态的 job 重置回 queued，防止僵尸 job */
  async resetRunningJobsToQueued(): Promise<number> {
    const result = await (this.prisma as any).analysisJob.updateMany({
      where: { status: "running" },
      data: {
        status: "queued",
        startedAt: null,
        errorCode: null,
        errorMessage: null
      }
    });
    return result.count;
  }

  async getAnalysisJobExecutionBundle(
    analysisJobId: string
  ): Promise<AnalysisJobExecutionBundle | null> {
    const analysisJob = await (this.prisma as any).analysisJob.findUnique({
      where: { id: analysisJobId }
    });
    if (!analysisJob) {
      return null;
    }

    const [repository, pullRequest] = await Promise.all([
      (this.prisma as any).repository.findUnique({
        where: { id: analysisJob.repositoryId }
      }),
      (this.prisma as any).pullRequest.findUnique({
        where: { id: analysisJob.pullRequestId }
      })
    ]);
    if (!repository || !pullRequest) {
      return null;
    }

    const installation = repository.githubInstallationId
      ? await (this.prisma as any).githubInstallation.findUnique({
          where: { id: repository.githubInstallationId }
        })
      : null;

    return {
      analysisJob: {
        id: analysisJob.id,
        organizationId: analysisJob.organizationId,
        repositoryId: analysisJob.repositoryId,
        pullRequestId: analysisJob.pullRequestId,
        status: analysisJob.status,
        triggerRef: analysisJob.triggerRef,
        headSha: analysisJob.headSha,
        maxDuration: analysisJob.maxDuration ?? 900,
        retryCount: analysisJob.retryCount,
        contextVersion: analysisJob.contextVersion,
        promptVersions: analysisJob.promptVersions,
        modelInfo: analysisJob.modelInfo,
        errorCode: analysisJob.errorCode,
        errorMessage: analysisJob.errorMessage,
        startedAt: analysisJob.startedAt,
        finishedAt: analysisJob.finishedAt
      },
      repository: {
        id: repository.id,
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        providerRepoId: Number(repository.providerRepoId),
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        settings: repository.settings
      },
      pullRequest: {
        id: pullRequest.id,
        organizationId: pullRequest.organizationId,
        repositoryId: pullRequest.repositoryId,
        number: pullRequest.number,
        title: pullRequest.title,
        description: pullRequest.description,
        state: pullRequest.state,
        baseBranch: pullRequest.baseBranch,
        headBranch: pullRequest.headBranch,
        baseSha: pullRequest.baseSha,
        headSha: pullRequest.headSha,
        latestReportId: pullRequest.latestReportId
      },
      installation: installation
        ? {
            id: installation.id,
            providerInstallationId: Number(installation.providerInstallationId)
          }
        : null
    };
  }

  async markAnalysisJobRunning(analysisJobId: string): Promise<void> {
    await (this.prisma as any).analysisJob.update({
      where: { id: analysisJobId },
      data: {
        status: "running",
        startedAt: new Date(),
        errorCode: null,
        errorMessage: null
      }
    });
  }

  async markAnalysisJobRetrying(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    await (this.prisma as any).analysisJob.update({
      where: { id: analysisJobId },
      data: {
        status: "retrying",
        retryCount: { increment: 1 },
        errorCode,
        errorMessage
      }
    });
  }

  async markAnalysisJobFailed(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    await (this.prisma as any).analysisJob.update({
      where: { id: analysisJobId },
      data: {
        status: "failed",
        errorCode,
        errorMessage,
        finishedAt: new Date()
      }
    });
  }

  async markAnalysisJobSucceeded(
    analysisJobId: string,
    contextVersion: string,
    promptVersions: Record<string, unknown>,
    modelInfo: Record<string, unknown>
  ): Promise<void> {
    await (this.prisma as any).analysisJob.update({
      where: { id: analysisJobId },
      data: {
        status: "succeeded",
        contextVersion,
        promptVersions,
        modelInfo,
        finishedAt: new Date()
      }
    });
  }

  async savePullRequestContext(context: PullRequestContextRecord): Promise<void> {
    await (this.prisma as any).pullRequestContext.upsert({
      where: { analysisJobId: context.analysisJobId },
      create: this.toContextData(context),
      update: this.toContextData(context)
    });
  }

  async saveChangeGraph(graph: ChangeGraphRecord): Promise<void> {
    await (this.prisma as any).pullRequestChangeGraph.upsert({
      where: { analysisJobId: graph.analysisJobId },
      create: this.toChangeGraphData(graph),
      update: this.toChangeGraphData(graph)
    });
  }

  async getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null> {
    const record = await (this.prisma as any).analysisReport.findUnique({
      where: { id: reportId }
    });
    if (!record) return null;
    return this.toAnalysisReportRecord(record);
  }

  async saveAnalysisReport(report: AnalysisReportRecord): Promise<void> {
    await (this.prisma as any).$transaction(async (tx: any) => {
      await tx.analysisReport.upsert({
        where: { analysisJobId: report.analysisJobId },
        create: this.toReportData(report),
        update: this.toReportData(report)
      });

      await tx.pullRequest.updateMany({
        where: {
          id: report.pullRequestId,
          headSha: report.headSha
        },
        data: {
          latestReportId: report.id
        }
      });
    });
  }

  async getGithubCheckRunByReport(
    analysisReportId: string
  ): Promise<GithubCheckRunRecord | null> {
    const record = await (this.prisma as any).githubCheckRun.findUnique({
      where: { analysisReportId }
    });
    return record ? this.toGithubCheckRunRecord(record) : null;
  }

  async saveGithubCheckRun(record: GithubCheckRunRecord): Promise<void> {
    await (this.prisma as any).githubCheckRun.upsert({
      where: { analysisReportId: record.analysisReportId },
      create: this.toGithubCheckRunData(record),
      update: this.toGithubCheckRunData(record)
    });
  }

  async listEnabledRulesByOrganization(organizationId: string): Promise<import("./worker-store.port").CustomRuleForAnalysis[]> {
    const rules = await (this.prisma as any).rule.findMany({
      where: { organizationId, enabled: true },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } }
    });
    return rules.map((rule: any) => ({
      id: rule.id,
      name: rule.name,
      description: rule.description,
      severity: rule.severity,
      content: rule.versions?.[0]?.content ?? "",
      scope: rule.scope ?? {}
    }));
  }

  async listActiveTeamMemories(organizationId: string): Promise<TeamMemoryForAnalysis[]> {
    const where: any = { organizationId, status: "active" };
    const memories = await (this.prisma as any).teamMemory.findMany({ where, orderBy: { confidence: "desc" } });
    return memories.map((m: any) => ({
      id: m.id,
      memory_type: m.memoryType,
      scope: m.scope,
      content: m.content,
      confidence: m.confidence
    }));
  }

  async getEngineeringPlan(planId: string): Promise<EngineeringPlanRecord | null> {
    const plan = await (this.prisma as any).engineeringPlan.findUnique({
      where: { id: planId }
    });
    if (!plan) return null;
    return {
      id: plan.id,
      organizationId: plan.organizationId,
      repositoryId: plan.repositoryId,
      sourceType: plan.sourceType,
      sourceId: plan.sourceId,
      sourceUrl: plan.sourceUrl,
      status: plan.status,
      requirementSummary: plan.requirementSummary,
      clarifyingQuestions: plan.clarifyingQuestions ?? [],
      affectedModules: plan.affectedModules ?? [],
      riskPaths: plan.riskPaths ?? [],
      relevantHistory: plan.relevantHistory ?? [],
      recommendedSteps: plan.recommendedSteps ?? [],
      testPlan: plan.testPlan ?? [],
      ownerSuggestions: plan.ownerSuggestions ?? [],
      agentSuitability: plan.agentSuitability ?? null,
      uncertaintyNotes: plan.uncertaintyNotes ?? [],
      sourceRefs: plan.sourceRefs ?? [],
      planVersion: plan.planVersion ?? 1,
      error: plan.error ?? null
    };
  }

  async updateEngineeringPlan(planId: string, data: Partial<Pick<EngineeringPlanRecord, "status" | "requirementSummary" | "clarifyingQuestions" | "affectedModules" | "riskPaths" | "relevantHistory" | "recommendedSteps" | "testPlan" | "ownerSuggestions" | "agentSuitability" | "uncertaintyNotes" | "sourceRefs" | "planVersion" | "error">>): Promise<void> {
    const updateData: Record<string, unknown> = {};
    if (data.status !== undefined) updateData.status = data.status;
    if (data.requirementSummary !== undefined) updateData.requirementSummary = data.requirementSummary;
    if (data.clarifyingQuestions !== undefined) updateData.clarifyingQuestions = data.clarifyingQuestions;
    if (data.affectedModules !== undefined) updateData.affectedModules = data.affectedModules;
    if (data.riskPaths !== undefined) updateData.riskPaths = data.riskPaths;
    if (data.relevantHistory !== undefined) updateData.relevantHistory = data.relevantHistory;
    if (data.recommendedSteps !== undefined) updateData.recommendedSteps = data.recommendedSteps;
    if (data.testPlan !== undefined) updateData.testPlan = data.testPlan;
    if (data.ownerSuggestions !== undefined) updateData.ownerSuggestions = data.ownerSuggestions;
    if (data.agentSuitability !== undefined) updateData.agentSuitability = data.agentSuitability;
    if (data.uncertaintyNotes !== undefined) updateData.uncertaintyNotes = data.uncertaintyNotes;
    if (data.sourceRefs !== undefined) updateData.sourceRefs = data.sourceRefs;
    if (data.planVersion !== undefined) updateData.planVersion = data.planVersion;
    if (data.error !== undefined) updateData.error = data.error;
    await (this.prisma as any).engineeringPlan.update({
      where: { id: planId },
      data: updateData
    });
  }

  async getRepositoryWithLanguages(repositoryId: string): Promise<{ fullName: string; primaryLanguage: string | null } | null> {
    const repo = await (this.prisma as any).repository.findUnique({
      where: { id: repositoryId }
    });
    if (!repo) return null;
    return {
      fullName: repo.fullName,
      primaryLanguage: repo.settings ? (repo.settings as any).primaryLanguage ?? null : null
    };
  }

  async listRecentPRs(repositoryId: string, limit: number): Promise<RecentPrRecord[]> {
    const reports = await (this.prisma as any).analysisReport.findMany({
      where: { repositoryId },
      orderBy: { generatedAt: "desc" },
      take: limit,
      select: { summary: true, riskLevel: true }
    });
    return reports.map((r: any) => ({
      title: r.summary ?? "",
      riskLevel: r.riskLevel ?? "medium"
    }));
  }

  async listRepositoryRiskPaths(repositoryId: string): Promise<RepositoryRiskPathRecord[]> {
    const repo = await (this.prisma as any).repository.findUnique({
      where: { id: repositoryId }
    });
    if (!repo?.settings) return [];
    const settings = repo.settings as any;
    const riskPaths: Array<{ patterns?: string[]; name?: string; severity?: string }> = settings.risk_paths ?? [];
    const result: RepositoryRiskPathRecord[] = [];
    for (const rp of riskPaths) {
      if (!rp.patterns) continue;
      for (const pattern of rp.patterns) {
        result.push({
          pattern,
          reason: rp.name ?? pattern
        });
      }
    }
    return result;
  }

  private toChangeGraphData(graph: ChangeGraphRecord): Record<string, unknown> {
    return {
      id: graph.id,
      organizationId: graph.organizationId,
      repositoryId: graph.repositoryId,
      pullRequestId: graph.pullRequestId,
      analysisJobId: graph.analysisJobId,
      headSha: graph.headSha,
      graphVersion: graph.graphVersion,
      fileClassifications: graph.fileClassifications,
      dependencyEdges: graph.dependencyEdges,
      testMappings: graph.testMappings,
      highRiskPaths: graph.highRiskPaths,
      verifiedChecks: graph.verifiedChecks,
      unverifiedAreas: graph.unverifiedAreas,
      riskSignals: graph.riskSignals,
      testSignals: graph.testSignals,
      owners: graph.owners as any,
      generatedAt: graph.generatedAt
    };
  }

  private toContextData(context: PullRequestContextRecord): Record<string, unknown> {
    return {
      id: context.id,
      organizationId: context.organizationId,
      repositoryId: context.repositoryId,
      pullRequestId: context.pullRequestId,
      analysisJobId: context.analysisJobId,
      headSha: context.headSha,
      baseSha: context.baseSha,
      contextVersion: context.contextVersion,
      prMetadata: context.prMetadata,
      changedFiles: context.changedFiles,
      diffChunks: context.diffChunks,
      checkRuns: context.checkRuns,
      commitStatuses: context.commitStatuses,
      unverifiedAreas: context.unverifiedAreas,
      fetchErrors: context.fetchErrors,
      codeowners: context.codeowners as any,
      isComplete: context.isComplete,
      fetchedAt: context.fetchedAt
    };
  }

  private toReportData(report: AnalysisReportRecord): Record<string, unknown> {
    return {
      id: report.id,
      organizationId: report.organizationId,
      repositoryId: report.repositoryId,
      pullRequestId: report.pullRequestId,
      analysisJobId: report.analysisJobId,
      headSha: report.headSha,
      evidencePackVersion: report.evidencePackVersion,
      summary: report.summary,
      riskLevel: report.riskLevel,
      recommendation: report.recommendation,
      findings: report.findings,
      missingTests: report.missingTests,
      evidencePack: report.evidencePack,
      promptVersions: report.promptVersions,
      modelInfo: report.modelInfo,
      rawOutputs: report.rawOutputs,
      validationErrors: report.validationErrors,
      uncertaintyNotes: report.uncertaintyNotes as any,
      generatedAt: report.generatedAt
    };
  }

  private toGithubCheckRunData(
    record: GithubCheckRunRecord
  ): Record<string, unknown> {
    return {
      id: record.id,
      organizationId: record.organizationId,
      repositoryId: record.repositoryId,
      pullRequestId: record.pullRequestId,
      analysisJobId: record.analysisJobId,
      analysisReportId: record.analysisReportId,
      headSha: record.headSha,
      checkRunId:
        record.checkRunId === null ? null : BigInt(record.checkRunId),
      status: record.status,
      conclusion: record.conclusion,
      detailsUrl: record.detailsUrl,
      publishError: record.publishError,
      retryCount: record.retryCount,
      publishedAt: record.publishedAt
    };
  }

  private toAnalysisReportRecord(record: any): AnalysisReportRecord {
    return {
      id: record.id,
      organizationId: record.organizationId,
      repositoryId: record.repositoryId,
      pullRequestId: record.pullRequestId,
      analysisJobId: record.analysisJobId,
      headSha: record.headSha,
      evidencePackVersion: record.evidencePackVersion,
      summary: record.summary,
      riskLevel: record.riskLevel,
      recommendation: record.recommendation,
      findings: record.findings ?? [],
      missingTests: record.missingTests ?? [],
      evidencePack: record.evidencePack ?? {},
      promptVersions: record.promptVersions ?? {},
      modelInfo: record.modelInfo ?? {},
      rawOutputs: record.rawOutputs ?? {},
      validationErrors: record.validationErrors ?? [],
      uncertaintyNotes: record.uncertaintyNotes ?? [],
      generatedAt: record.generatedAt ?? new Date()
    };
  }

  private toGithubCheckRunRecord(record: any): GithubCheckRunRecord {
    return {
      id: record.id,
      organizationId: record.organizationId,
      repositoryId: record.repositoryId,
      pullRequestId: record.pullRequestId,
      analysisJobId: record.analysisJobId,
      analysisReportId: record.analysisReportId,
      headSha: record.headSha,
      checkRunId: record.checkRunId === null ? null : Number(record.checkRunId),
      status: record.status,
      conclusion: record.conclusion,
      detailsUrl: record.detailsUrl,
      publishError: record.publishError,
      retryCount: record.retryCount,
      publishedAt: record.publishedAt
    };
  }
}
