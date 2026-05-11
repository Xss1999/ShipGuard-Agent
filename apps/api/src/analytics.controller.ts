import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

const DEFAULT_WINDOW_HOURS = 168;
const MAX_WINDOW_HOURS = 24 * 90;

@Controller()
export class AnalyticsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get("/api/v1/orgs/:orgId/analytics/risk-summary")
  @RequirePermission("report:read")
  async getRiskSummary(
    @Param("orgId") orgId: string,
    @Query("window_hours") windowHours?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const hours = parseWindowHours(windowHours);
    const since = windowStart(hours);
    const summary = await this.store.getRiskSummary(orgId, since);
    return apiOk(summary, request!);
  }

  @Get("/api/v1/orgs/:orgId/analytics/finding-breakdown")
  @RequirePermission("report:read")
  async getFindingBreakdown(
    @Param("orgId") orgId: string,
    @Query("window_hours") windowHours?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const hours = parseWindowHours(windowHours);
    const since = windowStart(hours);
    const breakdown = await this.store.getFindingBreakdown(orgId, since);
    return apiOk(breakdown, request!);
  }

  @Get("/api/v1/orgs/:orgId/analytics/value-report")
  @RequirePermission("report:read")
  async getValueReport(
    @Param("orgId") orgId: string,
    @Query("window_hours") windowHours?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const hours = parseWindowHours(windowHours);
    const since = windowStart(hours);
    const report = await this.store.getValueReport(orgId, since);
    return apiOk(report, request!);
  }
}

function parseWindowHours(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_WINDOW_HOURS;
  return Math.min(Math.floor(parsed), MAX_WINDOW_HOURS);
}

function windowStart(hours: number): Date {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}
