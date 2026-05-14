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
} from "../persistence/shipguard-store.port";
import { DebtScanner } from "./debt-scanner";
import { DebtHotSpotDto, DebtRadarSnapshotDto } from "@shipguard/shared";

@Controller()
export class DebtRadarController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly scanner: DebtScanner
  ) {}

  /** 触发技术债扫描 */
  @Post("/api/v1/orgs/:orgId/repos/:repoId/debt-radar/scan")
  @RequirePermission("report:write")
  async triggerScan(
    @Param("orgId") orgId: string,
    @Param("repoId") repoId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const snapshot = await this.scanner.scanRepository(orgId, repoId);
    return apiOk(toSnapshotDto(snapshot), request);
  }

  /** 获取最新一次扫描结果 */
  @Get("/api/v1/repos/:repoId/debt-radar/latest")
  @RequirePermission("report:read")
  async getLatest(
    @Param("repoId") repoId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const snapshot = await this.store.getLatestDebtRadarSnapshot(repoId);
    if (!snapshot) {
      return apiOk(null, request);
    }
    return apiOk(toSnapshotDto(snapshot), request);
  }

  /** 获取历史扫描记录 */
  @Get("/api/v1/repos/:repoId/debt-radar/history")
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
    const snapshots = await this.store.listDebtRadarSnapshots(repoId, limit);
    return apiOk(snapshots.map(toSnapshotDto), request);
  }
}

function toHotSpotDto(hotSpot: unknown): DebtHotSpotDto {
  const h = hotSpot as Record<string, unknown>;
  return {
    module: (h.module as string) ?? "",
    files: Array.isArray(h.files) ? (h.files as string[]) : [],
    score: (h.score as number) ?? 0,
    dimensions: {
      high_complexity:
        ((h.dimensions as Record<string, unknown>)?.high_complexity as number) ?? 0,
      high_incident:
        ((h.dimensions as Record<string, unknown>)?.high_incident as number) ?? 0,
      low_coverage:
        ((h.dimensions as Record<string, unknown>)?.low_coverage as number) ?? 0,
      missing_owner:
        ((h.dimensions as Record<string, unknown>)?.missing_owner as number) ?? 0,
      stale_dependency:
        ((h.dimensions as Record<string, unknown>)?.stale_dependency as number) ?? 0,
      repeat_review_issues:
        ((h.dimensions as Record<string, unknown>)?.repeat_review_issues as number) ?? 0,
    },
    recommendation: (h.recommendation as string) ?? "",
  };
}

function toSnapshotDto(snapshot: unknown): DebtRadarSnapshotDto {
  const s = snapshot as Record<string, unknown>;
  const hotSpotsRaw = Array.isArray(s.hotSpots) ? s.hotSpots : [];
  return {
    id: (s.id as string) ?? "",
    organization_id: (s.organizationId as string) ?? "",
    repository_id: (s.repositoryId as string) ?? "",
    snapshot_at: s.snapshotAt instanceof Date
      ? s.snapshotAt.toISOString()
      : String(s.snapshotAt ?? ""),
    hot_spots: hotSpotsRaw.map(toHotSpotDto),
    metrics: (s.metrics as Record<string, unknown>) ?? {},
    created_at: s.createdAt instanceof Date
      ? s.createdAt.toISOString()
      : String(s.createdAt ?? ""),
  };
}
