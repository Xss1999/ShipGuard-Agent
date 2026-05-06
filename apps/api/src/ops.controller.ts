import { Controller, Get, Inject, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

const ALPHA_METRICS_WINDOW_HOURS = 24;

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
}
