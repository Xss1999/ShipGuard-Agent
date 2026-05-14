import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  RolloutPlanRecord,
  RollbackPlanRecord
} from "./persistence/shipguard-store.port";

interface RollbackStep {
  step: number;
  description: string;
  automated?: boolean;
}

@Injectable()
export class RollbackPlanService {
  private readonly logger = new Logger(RollbackPlanService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 获取 release 的独立 rollback plan
   * 如果不存在，从 rollout plan 的 rollback_steps 中生成
   */
  async getRollbackPlan(releaseId: string): Promise<RollbackPlanRecord | null> {
    // 1. 尝试从 store 获取独立的 rollback plan（后续 store 实现后生效）
    try {
      const existing = await this.store.getRollbackPlanRecord(releaseId);
      if (existing) {
        this.logger.debug(`从 store 获取到独立 rollback plan: ${releaseId}`);
        return existing;
      }
    } catch (err: any) {
      this.logger.debug(`获取独立 rollback plan 失败，将从 rollout plan 生成: ${err?.message ?? err}`);
    }

    // 2. 从 rollout plan 的 rollbackSteps 生成独立 rollback plan
    return this.generateFromRolloutPlan(releaseId);
  }

  /**
   * 从 rollout plan 的 rollbackSteps 生成独立 rollback plan
   */
  async generateFromRolloutPlan(releaseId: string): Promise<RollbackPlanRecord | null> {
    const rolloutPlan = await this.store.getRolloutPlan(releaseId);
    if (!rolloutPlan) {
      this.logger.warn(`Rollout plan not found for release ${releaseId}，无法生成 rollback plan`);
      return null;
    }

    const steps = (rolloutPlan.rollbackSteps ?? []) as RollbackStep[];

    // 从 rollback steps 中提取分类信息
    const codeRollbackSteps: string[] = [];
    const configRollbackSteps: string[] = [];
    const databaseRollbackSteps: string[] = [];
    const verificationSteps: string[] = [];
    const notificationSteps: string[] = [];

    for (const step of steps) {
      const desc = step.description?.toLowerCase() ?? "";
      if (desc.includes("代码") || desc.includes("code") || desc.includes("回滚到上一版本") || desc.includes("revert")) {
        codeRollbackSteps.push(step.description);
      } else if (desc.includes("配置") || desc.includes("config")) {
        configRollbackSteps.push(step.description);
      } else if (desc.includes("数据库") || desc.includes("database") || desc.includes("migration") || desc.includes("数据回滚")) {
        databaseRollbackSteps.push(step.description);
      } else if (desc.includes("验证") || desc.includes("verify") || desc.includes("健康") || desc.includes("health") || desc.includes("检查") || desc.includes("check")) {
        verificationSteps.push(step.description);
      } else if (desc.includes("通知") || desc.includes("notify") || desc.includes("团队") || desc.includes("team")) {
        notificationSteps.push(step.description);
      } else {
        // 未分类的放入 verification
        verificationSteps.push(step.description);
      }
    }

    // 构建结构化的 rollback plan
    const id = `rbp_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    const record: Omit<RollbackPlanRecord, "createdAt" | "updatedAt"> = {
      id,
      releaseId: rolloutPlan.releaseId,
      organizationId: rolloutPlan.organizationId,
      codeRollback: codeRollbackSteps.length > 0
        ? codeRollbackSteps.join("；")
        : "回滚代码到上一版本",
      configRollback: configRollbackSteps.length > 0
        ? configRollbackSteps.join("；")
        : null,
      featureFlagRollback: "关闭相关 feature flag（如有）",
      databaseRollback: databaseRollbackSteps.length > 0
        ? databaseRollbackSteps.join("；")
        : null,
      dataRepair: null,
      verificationSteps: [
        ...verificationSteps.map((s) => ({ description: s, type: "verification" })),
        ...notificationSteps.map((s) => ({ description: s, type: "notification" }))
      ],
      owners: rolloutPlan.approvalRequirements ?? [],
      estimatedMinutes: rolloutPlan.estimatedDurationMinutes
        ? Math.ceil(rolloutPlan.estimatedDurationMinutes * 0.5)
        : null,
      risks: rolloutPlan.rollbackTriggers ?? []
    };

    // 保存到 store
    try {
      const saved = await this.store.saveRollbackPlanRecord(record);
      this.logger.log(`已保存独立 rollback plan: ${saved.id} for release ${releaseId}`);
      return saved;
    } catch (err: any) {
      this.logger.debug(`保存独立 rollback plan 失败: ${err?.message ?? err}`);
    }

    // 返回内存中的 rollback plan（未持久化，等 store 实现后会持久化）
    return {
      ...record,
      createdAt: new Date(),
      updatedAt: new Date()
    };
  }
}
