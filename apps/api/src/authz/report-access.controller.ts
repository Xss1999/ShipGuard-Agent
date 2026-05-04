import {
  Body,
  Controller,
  ForbiddenException,
  Inject,
  NotFoundException,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  GITHUB_REPO_PERMISSION_CHECKER,
  GithubRepoPermissionChecker
} from "./github-repo-permission-checker";

interface ReportAccessBody {
  report_id?: string;
  github_login?: string;
}

@Controller()
export class ReportAccessController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject(GITHUB_REPO_PERMISSION_CHECKER)
    private readonly permissionChecker: GithubRepoPermissionChecker
  ) {}

  @Post("/api/v1/authz/report-access")
  async checkReportAccess(
    @Body() body: ReportAccessBody,
    @Req() request: Request
  ): Promise<unknown> {
    const reportId = stringValue(body.report_id);
    const githubLogin = stringValue(body.github_login);
    if (!reportId || !githubLogin) {
      throw new ForbiddenException("Repository access denied");
    }

    const context = await this.store.getReportAccessContext(reportId);
    if (!context) {
      throw new NotFoundException("Analysis report not found");
    }

    const decision = await this.permissionChecker.getPermission({
      installationId: context.installation.providerInstallationId,
      owner: context.repository.owner,
      repo: context.repository.name,
      githubLogin
    });

    await this.store.appendAuditLog({
      organizationId: context.report.organizationId,
      actorType: "github_user",
      action: decision.allowed ? "report_access_allowed" : "report_access_denied",
      resourceType: "analysis_report",
      resourceId: context.report.id,
      metadata: {
        github_login: githubLogin,
        repository_id: context.repository.id,
        permission: decision.permission,
        role_name: decision.roleName
      }
    });

    if (!decision.allowed) {
      throw new ForbiddenException("Repository access denied");
    }

    return apiOk(
      {
        allowed: true,
        permission: decision.permission,
        role_name: decision.roleName
      },
      request
    );
  }
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}
