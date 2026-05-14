import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { PrismaService } from "./persistence/prisma/prisma.service";

const ALPHA_METRICS_WINDOW_HOURS = 24;
const PILOT_WINDOW_DEFAULT_HOURS = 168;
const PILOT_WINDOW_MAX_HOURS = 24 * 90;

@Controller()
export class OpsController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly prisma: PrismaService
  ) {}

  @Get("/api/v1/ops/alpha-metrics")
  async getAlphaMetrics(@Req() request: Request): Promise<unknown> {
    const since = new Date(
      Date.now() - ALPHA_METRICS_WINDOW_HOURS * 60 * 60 * 1000
    );
    const metrics = await this.store.getAlphaMetrics(since);
    return apiOk(
      {
        window_hours: metrics.windowHours,
        jobs: {
          total: metrics.jobs.total,
          succeeded: metrics.jobs.succeeded,
          failed: metrics.jobs.failed,
          running: metrics.jobs.running,
          queued: metrics.jobs.queued,
          success_rate: metrics.jobs.successRate
        },
        github_checks: {
          publish_failed: metrics.githubChecks.publishFailed
        },
        feedback: metrics.feedback
      },
      request
    );
  }

  @Get("/api/v1/ops/stale-jobs")
  async getStaleJobs(@Req() request: Request): Promise<unknown> {
    const now = new Date();
    const staleQueuedCutoff = new Date(
      now.getTime() - 30 * 60 * 1000
    );

    // 查询 queued 超过 30 分钟的 stale job 列表（仅返回 ID 和时间）
    const staleQueued = await (this.prisma as any).analysisJob.findMany({
      where: {
        status: "queued",
        createdAt: { lt: staleQueuedCutoff }
      },
      select: {
        id: true,
        createdAt: true,
        repositoryId: true
      },
      orderBy: { createdAt: "asc" }
    });

    // 查询 running 超过 maxDuration*2 的 stale job（内存过滤）
    const runningJobs = await (this.prisma as any).analysisJob.findMany({
      where: { status: "running", startedAt: { not: null } },
      select: {
        id: true,
        maxDuration: true,
        startedAt: true,
        repositoryId: true
      }
    });

    const nowMs = Date.now();
    const staleRunning = runningJobs.filter(
      (j: { id: string; maxDuration: number | null; startedAt: Date }) => {
        const maxDuration = j.maxDuration ?? 900;
        return j.startedAt.getTime() < nowMs - maxDuration * 2 * 1000;
      }
    );

    return apiOk(
      {
        stale_queued_count: staleQueued.length,
        stale_running_count: staleRunning.length,
        stale_queued: staleQueued.map((j: any) => ({
          id: j.id,
          created_at: j.createdAt,
          repository_id: j.repositoryId
        })),
        stale_running: staleRunning.map((j: any) => ({
          id: j.id,
          started_at: j.startedAt,
          max_duration: j.maxDuration ?? 900,
          repository_id: j.repositoryId
        }))
      },
      request
    );
  }

  @Get("/api/v1/ops/pilot-prs")
  async getPilotPullRequests(
    @Req() request: Request,
    @Query("window_hours") windowHours?: string
  ): Promise<unknown> {
    const hours = parsePilotWindowHours(windowHours);
    const since = windowStart(hours);
    const prs = await this.store.getPilotPullRequests(since);
    return apiOk(
      {
        window_hours: hours,
        items: prs
      },
      request
    );
  }

  @Get("/api/v1/ops/pilot-feedback")
  async getPilotFeedback(
    @Req() request: Request,
    @Query("window_hours") windowHours?: string
  ): Promise<unknown> {
    const hours = parsePilotWindowHours(windowHours);
    const since = windowStart(hours);
    const feedback = await this.store.getPilotFeedbackSummary(since);
    return apiOk(
      {
        window_hours: hours,
        ...feedback
      },
      request
    );
  }

  @Get("/api/v1/ops/pilot-summary")
  async getPilotSummary(
    @Req() request: Request,
    @Query("window_hours") windowHours?: string
  ): Promise<unknown> {
    const hours = parsePilotWindowHours(windowHours);
    const since = windowStart(hours);
    const summary = await this.store.getPilotSummary(since);
    return apiOk(
      {
        ...summary,
        window_hours: hours
      },
      request
    );
  }
}

function parsePilotWindowHours(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return PILOT_WINDOW_DEFAULT_HOURS;
  }
  return Math.min(Math.floor(parsed), PILOT_WINDOW_MAX_HOURS);
}

function windowStart(hours: number): Date {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}
