import { Injectable, Inject, Logger } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  ReleaseRecord,
  ReleaseReportRecord,
  RolloutPlanRecord
} from "./persistence/shipguard-store.port";
import {
  ReleaseGateStatusDto,
  FindingSummary,
  ApprovalRequirement
} from "@shipguard/shared";

/** 用于 includedPrs / migrationRisks 中提取风险信息的内部类型 */
interface PrRiskItem {
  prId?: string;
  prTitle?: string;
  riskLevel?: string;
  recommendation?: string;
  findingCount?: number;
  highRiskCount?: number;
}

interface MigrationRiskItem {
  risk_level?: string;
  file_path?: string;
  risk_type?: string;
}

@Injectable()
export class ReleaseGateService {
  private readonly logger = new Logger(ReleaseGateService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 检查 release 是否允许继续（CI/CD gate check）
   */
  async checkGateStatus(releaseId: string): Promise<ReleaseGateStatusDto> {
    // 1. 获取 release
    const release = await this.store.getRelease(releaseId);
    if (!release) {
      throw new Error("Release not found");
    }

    // 2. 获取 report（可能不存在）
    const report = await this.store.getReleaseReport(releaseId);

    // 3. 提取 blockers 和 recommendation
    let allowed = true;
    let recommendation = "ready_to_release";
    let blockers: FindingSummary[] = [];

    if (report) {
      // 检查 release_recommendation 级别的阻断
      if (report.releaseRecommendation === "release_blocker") {
        allowed = false;
        recommendation = "release_blocker";
      } else if (report.releaseRecommendation === "needs_fix_before_release") {
        allowed = false;
        recommendation = "needs_fix_before_release";
      } else if (report.releaseRecommendation === "release_with_caution") {
        recommendation = "release_with_caution";
      }

      // 从 includedPrs 和 migrationRisks 中提取具体 blockers
      blockers = this.extractBlockers(report);

      // 如果有 critical blockers，强制不允许
      if (blockers.length > 0 && allowed) {
        const hasCritical = blockers.some((b) => b.severity === "critical");
        if (hasCritical) {
          allowed = false;
          if (recommendation === "ready_to_release") {
            recommendation = "needs_fix_before_release";
          }
        }
      }
    } else {
      recommendation = "no_report";
    }

    // 4. 获取审批要求状态
    const requiredApprovals = await this.getApprovalRequirements(release);

    // 5. 如果审批要求未满足，不允许通过
    if (requiredApprovals.some((a) => !a.satisfied)) {
      allowed = false;
    }

    return {
      release_id: releaseId,
      allowed,
      recommendation,
      blockers,
      required_approvals: requiredApprovals,
      checked_at: new Date().toISOString()
    };
  }

  /**
   * 提取 blockers（从 includedPrs 和 migrationRisks 中提取 critical/high risk 项）
   */
  private extractBlockers(report: ReleaseReportRecord): FindingSummary[] {
    const blockers: FindingSummary[] = [];

    // 从 included PRs 中提取高风险项
    const includedPrs = (report.includedPrs ?? []) as PrRiskItem[];
    for (const pr of includedPrs) {
      const riskLevel = pr.riskLevel ?? "low";
      if (riskLevel === "critical" || riskLevel === "high") {
        blockers.push({
          id: pr.prId ?? `unknown-${blockers.length}`,
          severity: riskLevel,
          title: pr.prTitle ?? "Unknown PR",
          category: "release_pr"
        });
      }
    }

    // 从 migration risks 中提取高风险项
    const migrationRisks = (report.migrationRisks ?? []) as MigrationRiskItem[];
    for (const risk of migrationRisks) {
      const riskLevel = risk.risk_level ?? "low";
      if (riskLevel === "critical" || riskLevel === "high") {
        blockers.push({
          id: `migration-${blockers.length}`,
          severity: riskLevel,
          title: risk.file_path ?? "Unknown migration",
          category: risk.risk_type ?? "migration"
        });
      }
    }

    return blockers;
  }

  /**
   * 获取审批要求状态
   */
  private async getApprovalRequirements(release: ReleaseRecord): Promise<ApprovalRequirement[]> {
    // 1. 获取关联的 rolloutPlan
    const plan = await this.store.getRolloutPlan(release.id);

    // 2. 从 rolloutPlan.approvalRequirements 提取要求
    const planApprovals = (plan?.approvalRequirements ?? []) as Array<{
      role?: string;
      description?: string;
    }>;

    if (planApprovals.length > 0) {
      return planApprovals.map((req) => ({
        role: req.role ?? "unknown",
        min_count: 1,
        approved_count: 0,
        satisfied: false
      }));
    }

    // 3. 默认要求: 至少 1 个 owner 角色审批
    return [
      {
        role: "owner",
        min_count: 1,
        approved_count: 0,
        satisfied: false
      }
    ];
  }

  /**
   * 追加 gate check 审计日志
   */
  async appendGateCheckAuditLog(
    release: ReleaseRecord,
    gateStatus: ReleaseGateStatusDto
  ): Promise<void> {
    await this.store.appendAuditLog({
      organizationId: release.organizationId,
      actorType: "system",
      action: "release_gate_checked",
      resourceType: "release",
      resourceId: release.id,
      metadata: {
        allowed: gateStatus.allowed,
        blocker_count: gateStatus.blockers.length,
        recommendation: gateStatus.recommendation
      }
    });
  }
}
