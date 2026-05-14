import {
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  DependencyScanRunRecord,
} from "../persistence/shipguard-store.port";
import { DepUpgradeService } from "./dep-upgrade.service";
import { DependencyScanRunDto } from "@shipguard/shared";

@Controller()
export class DepMaintenanceController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly depUpgradeService: DepUpgradeService
  ) {}

  /** 触发依赖扫描 */
  @Post("/api/v1/orgs/:orgId/repos/:repoId/dependency-scan")
  @RequirePermission("report:write")
  async triggerScan(
    @Param("orgId") orgId: string,
    @Param("repoId") repoId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const scanRun = await this.depUpgradeService.scanRepository(
      orgId,
      repoId,
      "full"
    );
    return apiOk(toScanRunDto(scanRun), request);
  }

  /** 获取最近一次依赖扫描 */
  @Get("/api/v1/repos/:repoId/dependency-scans/latest")
  @RequirePermission("report:read")
  async getLatest(
    @Param("repoId") repoId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const runs = await this.store.listDependencyScanRuns(repoId, 1);
    const latest = runs[0] ?? null;
    return apiOk(latest ? toScanRunDto(latest) : null, request);
  }

  /** 获取历史扫描记录 */
  @Get("/api/v1/repos/:repoId/dependency-scans")
  @RequirePermission("report:read")
  async getHistory(
    @Param("repoId") repoId: string,
    @Query("limit") limitStr: string | undefined,
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(
      Math.max(parseInt(limitStr ?? "20", 10) || 20, 1),
      100
    );
    const runs = await this.store.listDependencyScanRuns(repoId, limit);
    return apiOk(runs.map(toScanRunDto), request);
  }
}

function toScanRunDto(record: DependencyScanRunRecord): DependencyScanRunDto {
  return {
    id: record.id,
    organization_id: record.organizationId,
    repository_id: record.repositoryId,
    scan_type: record.scanType,
    status: record.status,
    dependencies: Array.isArray(record.dependencies) ? (record.dependencies as any[]) : [],
    security_alerts: Array.isArray(record.securityAlerts) ? (record.securityAlerts as any[]) : [],
    risk_report: record.riskReport ?? null,
    created_at:
      record.createdAt instanceof Date
        ? record.createdAt.toISOString()
        : String(record.createdAt),
    updated_at:
      record.updatedAt instanceof Date
        ? record.updatedAt.toISOString()
        : String(record.updatedAt),
  };
}
