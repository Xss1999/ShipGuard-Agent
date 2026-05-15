import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata
} from "@nestjs/common";
import { Request } from "express";
import { Reflector } from "@nestjs/core";
import { hasPermission, isValidRole } from "./permissions";
import { Permission } from "./permissions";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  userIdFromRequest,
  setResolvedOrgId,
  getResolvedOrgId
} from "../common/user-context";

export const REQUIRE_PERMISSION_KEY = "shipguard:permission";

export const RequirePermission = (permission: Permission) =>
  SetMetadata(REQUIRE_PERMISSION_KEY, permission);

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    const requiredPermission = this.reflector.get<Permission | undefined>(
      REQUIRE_PERMISSION_KEY,
      context.getHandler()
    );

    if (!requiredPermission) {
      return true;
    }

    const userId = userIdFromRequest(request);
    if (!userId) {
      throw new ForbiddenException("User identity required");
    }

    const orgId = await this.resolveOrgId(request);
    if (!orgId) {
      throw new ForbiddenException("Organization context required");
    }

    const member = await this.store.getOrganizationMember(orgId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    if (!isValidRole(member.role)) {
      throw new ForbiddenException(`Invalid role: ${member.role}`);
    }

    if (!hasPermission(member.role, requiredPermission)) {
      throw new ForbiddenException(
        `Insufficient permissions. Required: ${requiredPermission}, your role: ${member.role}`
      );
    }

    setResolvedOrgId(request, orgId);

    return true;
  }

  /**
   * 从路由参数或资源 ID 解析 organizationId。
   * 优先使用已缓存的 orgId 或路由中的 :orgId 参数，
   * 否则通过查询 store 从资源记录中提取 organizationId。
   */
  private async resolveOrgId(request: Request): Promise<string | null> {
    const existing = getResolvedOrgId(request);
    if (existing) return existing;

    const params = (request as any).params ?? {};
    if (params.orgId) return params.orgId;

    // 按参数名逐一尝试从 store 解析 organizationId
    // repoId → RepositoryRecord.organizationId
    if (params.repoId) {
      const repo = await this.store.getRepository(params.repoId);
      if (repo) return repo.organizationId;
    }

    // prId → PullRequestRecord.organizationId
    if (params.prId) {
      const pr = await this.store.getPullRequest(params.prId);
      if (pr) return pr.organizationId;
    }

    // reportId → AnalysisReportRecord.organizationId
    if (params.reportId) {
      const report = await this.store.getAnalysisReport(params.reportId);
      if (report) return report.organizationId;
    }

    // releaseId → ReleaseRecord.organizationId
    if (params.releaseId) {
      const release = await this.store.getRelease(params.releaseId);
      if (release) return release.organizationId;
    }

    // jobId → AnalysisJobRecord.organizationId
    if (params.jobId) {
      const job = await this.store.getAnalysisJob(params.jobId);
      if (job) return job.organizationId;
    }

    // ruleId → RuleRecord.organizationId
    if (params.ruleId) {
      const rule = await this.store.getRule(params.ruleId);
      if (rule) return rule.organizationId;
    }

    // memoryId → TeamMemoryRecord.organizationId
    if (params.memoryId) {
      const memory = await this.store.getTeamMemory(params.memoryId);
      if (memory) return memory.organizationId;
    }

    // planId → EngineeringPlanRecord.organizationId
    if (params.planId) {
      const plan = await this.store.getEngineeringPlan(params.planId);
      if (plan) return plan.organizationId;
    }

    // taskId → AgentTaskRecord.organizationId
    if (params.taskId) {
      const task = await this.store.getAgentTask(params.taskId);
      if (task) return task.organizationId;
    }

    // 当路由参数中无法解析时，尝试从请求体中提取 report_id
    // 适用于 POST /api/v1/agent-tasks 等无 :orgId 参数的端点
    const body = (request as any).body ?? {};
    if (typeof body.report_id === "string" && body.report_id.length > 0) {
      const report = await this.store.getAnalysisReport(body.report_id);
      if (report) return report.organizationId;
    }

    return null;
  }
}
