import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

const ALPHA_METRICS_WINDOW_HOURS = 24;
const PILOT_WINDOW_DEFAULT_HOURS = 168;
const PILOT_WINDOW_MAX_HOURS = 24 * 90;

@Controller()
export class OpsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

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
