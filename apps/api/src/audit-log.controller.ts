import {
  Controller,
  Get,
  Inject,
  Query,
  Param,
  Req,
  Res
} from "@nestjs/common";
import { Request, Response } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { RequirePermission } from "./authz/rbac.guard";

@Controller("/api/v1/orgs/:orgId/audit-logs")
export class AuditLogController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get()
  @RequirePermission("report:read")
  async list(
    @Param("orgId") orgId: string,
    @Query("action") action?: string,
    @Query("resource_type") resourceType?: string,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = limitStr ? parseInt(limitStr, 10) : 50;
    const result = await this.store.listAuditLogs({
      organizationId: orgId,
      action: action ?? undefined,
      resourceType: resourceType ?? undefined,
      limit: Math.min(limit, 200),
      cursor: cursor ?? undefined
    });
    return apiOk(result, request!);
  }

  /**
   * 导出审计日志为 CSV
   * GET /api/v1/orgs/:orgId/audit-logs/export?format=csv&action=...&resource_type=...
   */
  @Get("export")
  @RequirePermission("report:read")
  async export(
    @Param("orgId") orgId: string,
    @Res() response: Response,
    @Query("action") action?: string,
    @Query("resource_type") resourceType?: string
  ): Promise<void> {
    const result = await this.store.listAuditLogs({
      organizationId: orgId,
      action: action ?? undefined,
      resourceType: resourceType ?? undefined,
      limit: 5000 // 导出上限
    });

    const rows = (result as any).items ?? result;
    const csv = auditLogsToCsv(Array.isArray(rows) ? rows : []);

    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="audit-logs-${orgId}.csv"`);
    response.send("\uFEFF" + csv);
  }
}

/** 审计日志转 CSV */
function auditLogsToCsv(logs: any[]): string {
  if (logs.length === 0) return "id,created_at,actor_type,actor_user_id,action,resource_type,resource_id\n";

  const headers = ["id", "created_at", "actor_type", "actor_user_id", "action", "resource_type", "resource_id"];
  const lines = [
    headers.join(","),
    ...logs.map((log) =>
      headers.map((h) => escapeCsvField(String(log[h] ?? ""))).join(",")
    )
  ];
  return lines.join("\n");
}

/** CSV 字段转义 */
function escapeCsvField(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
