import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import {
  AgentActionLogRecord,
  AgentPatchRecord,
  AgentReportContext,
  AgentRunnerStore,
  AgentRunnerTaskRecord,
  SandboxRunRecord
} from "../ports";

export class PrismaAgentRunnerStore implements AgentRunnerStore {
  private readonly prisma: PrismaClient;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for PrismaAgentRunnerStore");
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

  async createTask(task: AgentRunnerTaskRecord): Promise<void> {
    await (this.prisma as any).agentTask.create({
      data: {
        id: task.id,
        organizationId: task.organizationId,
        repositoryId: task.repositoryId,
        pullRequestId: task.pullRequestId,
        analysisReportId: task.reportId,
        provider: task.provider,
        status: task.status,
        taskType: task.taskType,
        headSha: task.headSha ?? null,
        source: task.source ?? {},
        instructions: task.instructions,
        arbitrationGroupId: task.arbitrationGroupId ?? null,
      },
    });
  }

  async getTask(taskId: string): Promise<AgentRunnerTaskRecord | null> {
    const task = await (this.prisma as any).agentTask.findUnique({
      where: { id: taskId },
      include: {
        repository: { include: { githubInstallation: true } },
        analysisReport: {
          select: {
            summary: true,
            riskLevel: true,
            recommendation: true,
            findings: true,
            missingTests: true,
            evidencePack: true
          }
        }
      }
    });
    if (!task?.repository) {
      return null;
    }

    return {
      id: task.id,
      organizationId: task.organizationId,
      repositoryId: task.repositoryId,
      pullRequestId: task.pullRequestId,
      reportId: task.analysisReportId,
      provider: task.provider,
      status: task.status,
      taskType: task.taskType,
      headSha: task.headSha,
      errorCode: task.errorCode ?? null,
      errorMessage: task.errorMessage ?? null,
      arbitrationGroupId: task.arbitrationGroupId ?? null,
      arbitrationScore: task.arbitrationScore ?? null,
      providerInstallationId: task.repository.githubInstallation
        ? Number(task.repository.githubInstallation.providerInstallationId)
        : null,
      repositoryFullName: task.repository.fullName,
      source: task.source ?? {},
      instructions: task.instructions,
      reportContext: extractReportContext(task.analysisReport)
    };
  }

  async markTaskRunning(taskId: string): Promise<void> {
    await this.updateTask(taskId, {
      status: "running",
      errorCode: null,
      errorMessage: null
    });
  }

  async markTaskCompleted(taskId: string): Promise<void> {
    await this.updateTask(taskId, { status: "completed" });
  }

  async markTaskVerificationFailed(taskId: string, message: string): Promise<void> {
    await this.updateTask(taskId, {
      status: "verification_failed",
      errorCode: "verification_failed",
      errorMessage: message
    });
  }

  async markTaskFailed(
    taskId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    await this.updateTask(taskId, {
      status: "failed",
      errorCode,
      errorMessage
    });
  }

  async savePatch(record: AgentPatchRecord): Promise<void> {
    const task = await this.requireTask(record.agentTaskId);
    await (this.prisma as any).agentPatch.upsert({
      where: { agentTaskId: record.agentTaskId },
      create: {
        id: record.id,
        organizationId: task.organizationId,
        repositoryId: task.repositoryId,
        pullRequestId: task.pullRequestId,
        analysisReportId: task.reportId,
        agentTaskId: record.agentTaskId,
        patchText: record.patchText,
        changedFiles: record.changedFiles,
        testsAdded: record.testsAdded,
        testsRun: record.testsRun,
        explanation: record.explanation,
        confidence: record.confidence,
        knownLimitations: record.knownLimitations
      },
      update: {
        patchText: record.patchText,
        changedFiles: record.changedFiles,
        testsAdded: record.testsAdded,
        testsRun: record.testsRun,
        explanation: record.explanation,
        confidence: record.confidence,
        knownLimitations: record.knownLimitations
      }
    });
  }

  async saveActionLog(record: AgentActionLogRecord): Promise<void> {
    const task = await this.requireTask(record.agentTaskId);
    await (this.prisma as any).agentActionLog.create({
      data: {
        id: record.id,
        organizationId: task.organizationId,
        repositoryId: task.repositoryId,
        pullRequestId: task.pullRequestId,
        agentTaskId: record.agentTaskId,
        command: record.command,
        stdout: record.stdout,
        stderr: record.stderr,
        exitCode: record.exitCode,
        durationMs: record.durationMs
      }
    });
  }

  async saveSandboxRun(record: SandboxRunRecord): Promise<void> {
    const task = await this.requireTask(record.agentTaskId);
    await (this.prisma as any).sandboxRun.upsert({
      where: { agentTaskId: record.agentTaskId },
      create: {
        id: record.id,
        organizationId: task.organizationId,
        repositoryId: task.repositoryId,
        pullRequestId: task.pullRequestId,
        analysisReportId: task.reportId,
        agentTaskId: record.agentTaskId,
        status: record.status,
        policy: record.policy,
        verificationSteps: record.verificationSteps
      },
      update: {
        status: record.status,
        policy: record.policy,
        verificationSteps: record.verificationSteps
      }
    });
  }

  async getPatch(taskId: string): Promise<AgentPatchRecord | null> {
    const patch = await (this.prisma as any).agentPatch.findUnique({
      where: { agentTaskId: taskId },
    });
    if (!patch) {
      return null;
    }
    return {
      id: patch.id,
      agentTaskId: patch.agentTaskId,
      patchText: patch.patchText,
      changedFiles: patch.changedFiles ?? [],
      testsAdded: patch.testsAdded ?? [],
      testsRun: patch.testsRun ?? [],
      explanation: patch.explanation ?? "",
      confidence: patch.confidence ?? null,
      knownLimitations: patch.knownLimitations ?? [],
    };
  }

  async getSandboxRun(taskId: string): Promise<SandboxRunRecord | null> {
    const run = await (this.prisma as any).sandboxRun.findUnique({
      where: { agentTaskId: taskId },
    });
    if (!run) {
      return null;
    }
    return {
      id: run.id,
      agentTaskId: run.agentTaskId,
      status: run.status,
      policy: run.policy ?? {},
      verificationSteps: run.verificationSteps ?? [],
    };
  }

  async getTasksByArbitrationGroupId(
    arbitrationGroupId: string
  ): Promise<AgentRunnerTaskRecord[]> {
    const tasks = await (this.prisma as any).agentTask.findMany({
      where: { arbitrationGroupId },
      include: {
        repository: { include: { githubInstallation: true } },
        analysisReport: {
          select: {
            summary: true,
            riskLevel: true,
            recommendation: true,
            findings: true,
            missingTests: true,
            evidencePack: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return tasks
      .filter((task: any) => task?.repository)
      .map((task: any) => ({
        id: task.id,
        organizationId: task.organizationId,
        repositoryId: task.repositoryId,
        pullRequestId: task.pullRequestId,
        reportId: task.analysisReportId,
        provider: task.provider,
        status: task.status,
        taskType: task.taskType,
        headSha: task.headSha,
        errorCode: task.errorCode ?? null,
        errorMessage: task.errorMessage ?? null,
        arbitrationGroupId: task.arbitrationGroupId ?? null,
        arbitrationScore: task.arbitrationScore ?? null,
        providerInstallationId: task.repository.githubInstallation
          ? Number(task.repository.githubInstallation.providerInstallationId)
          : null,
        repositoryFullName: task.repository.fullName,
        source: task.source ?? {},
        instructions: task.instructions,
        reportContext: extractReportContext(task.analysisReport),
      }));
  }

  async updateTaskArbitrationScore(
    taskId: string,
    score: number
  ): Promise<void> {
    await this.updateTask(taskId, { arbitrationScore: score });
  }

  private async requireTask(taskId: string): Promise<AgentRunnerTaskRecord> {
    const task = await this.getTask(taskId);
    if (!task) {
      throw new Error(`Agent task ${taskId} not found`);
    }
    return task;
  }

  private async updateTask(
    taskId: string,
    data: Record<string, unknown>
  ): Promise<void> {
    await (this.prisma as any).agentTask.update({
      where: { id: taskId },
      data
    });
  }
}

function extractReportContext(report: any): AgentReportContext | null {
  if (!report) {
    return null;
  }
  const evidencePack = report.evidencePack as Record<string, unknown> | null;
  const files = evidencePack?.files as Record<string, unknown> | undefined;
  const changedFiles = Array.isArray(files?.changed_files)
    ? (files.changed_files as Array<Record<string, unknown>>).map((f) => ({
        path: String(f.path ?? f.filename ?? "unknown"),
        status: String(f.status ?? "modified"),
        category: String(f.category ?? "unknown")
      }))
    : [];
  return {
    summary: String(report.summary ?? ""),
    riskLevel: String(report.riskLevel ?? "medium"),
    recommendation: String(report.recommendation ?? "merge_with_caution"),
    findings: Array.isArray(report.findings)
      ? report.findings.map((f: Record<string, unknown>) => ({
          severity: String(f.severity ?? "medium"),
          title: String(f.title ?? ""),
          description: String(f.description ?? ""),
          file_path: f.file_path ? String(f.file_path) : null,
          evidence: f.evidence ? String(f.evidence) : null,
          recommendation: f.recommendation ? String(f.recommendation) : null
        }))
      : [],
    missingTests: Array.isArray(report.missingTests ?? report.missing_tests)
      ? (report.missingTests ?? report.missing_tests).map((t: Record<string, unknown>) => ({
          area: String(t.area ?? ""),
          reason: String(t.reason ?? ""),
          suggested_test: String(t.suggested_test ?? t.suggestedTest ?? "")
        }))
      : [],
    changedFiles
  };
}
