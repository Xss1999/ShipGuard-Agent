import {
  Body,
  Controller,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { CreateReportSessionInput, ReportSessionDto } from "@shipguard/shared";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller()
export class ReportSessionsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Post("/api/v1/reports/:reportId/sessions")
  @RequirePermission("report:read")
  async createSession(
    @Param("reportId") reportId: string,
    @Body() body: CreateReportSessionInput,
    @Headers("x-shipguard-user-id") userId: string,
    @Req() request: Request
  ): Promise<unknown> {
    if (!userId) {
      throw new NotFoundException("x-shipguard-user-id header is required");
    }
    const githubLogin = userId.replace(/^user_github_\d+$/, (m) => m);
    const session = await this.store.saveReportSession({
      reportId,
      viewerGithubLogin: githubLogin,
      data: body
    });
    return apiOk(session, request);
  }
}
