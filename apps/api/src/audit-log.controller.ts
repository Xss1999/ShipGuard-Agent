import {
  Controller,
  Get,
  Inject,
  Query,
  Param,
  Req
} from "@nestjs/common";
import { Request } from "express";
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
}
