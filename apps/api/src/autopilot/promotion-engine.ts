// ============================================================================
// F32 - Multi-Environment Promotion Engine — 推进引擎
// 处理版本在各环境间的自动推进流程，含测试执行、审批闸门和推进历史
// ============================================================================

import { Injectable, Optional, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import { EnvironmentManager } from "./environment-manager";
import { NotificationService } from "../notifications/notification.service";
import type {
  EnvironmentType,
  PromotionStatus,
  PromotionRecord,
  TestResult,
} from "./environment-models";
import { getNextEnvironment, ENVIRONMENT_ORDER } from "./environment-models";

/**
 * 推进引擎
 *
 * 负责管理版本在各环境间的推进流程：
 * 1. PR merge → 自动部署到 development
 * 2. Smoke test 通过 → 推进到 staging
 * 3. Integration test 通过 → 检查是否需要审批 → 推进到 production
 *
 * 当前使用模拟的 CI/CD 集成（无真实 Jenkins/GitHub Actions）。
 */
@Injectable()
export class PromotionEngine {
  private readonly logger = new Logger(PromotionEngine.name);

  /** 内存存储：推进历史 */
  private readonly promotionHistory = new Map<string, PromotionRecord[]>();

  constructor(
    private readonly envManager: EnvironmentManager,
    @Optional() private readonly notificationService?: NotificationService
  ) {}

  // ==========================================================================
  // 推进操作
  // ==========================================================================

  /**
   * 推进版本到下一个环境
   * 执行步骤：状态校验 → 目标环境部署 → 测试 → 审批检查 → 完成
   *
   * @param workflowId 关联的工作流 ID
   * @param orgId 组织 ID
   * @param from 源环境类型
   * @param to 目标环境类型
   * @returns 推进记录
   */
  async promote(
    workflowId: string,
    orgId: string,
    from: EnvironmentType,
    to: EnvironmentType
  ): Promise<PromotionRecord> {
    // 1. 校验源环境存在且有版本
    const fromEnv = await this.envManager.getEnvironment(orgId, from);
    if (!fromEnv) {
      throw new Error(`源环境不存在: ${from}`);
    }
    if (!fromEnv.currentVersion) {
      throw new Error(`源环境 ${from} 没有已部署的版本，无法推进`);
    }

    // 2. 校验目标环境存在
    const toEnv = await this.envManager.getEnvironment(orgId, to);
    if (!toEnv) {
      throw new Error(`目标环境不存在: ${to}`);
    }

    // 3. 检查是否可以推进
    const { canPromote, reason } = await this.canPromote(orgId, from);
    if (!canPromote) {
      throw new Error(`无法推进: ${reason}`);
    }

    // 4. 创建推进记录
    const id = stableId("promo", randomUUID());
    const version = fromEnv.currentVersion;
    const record: PromotionRecord = {
      id,
      workflowId,
      orgId,
      fromEnvironment: from,
      toEnvironment: to,
      status: "in_progress",
      version,
      startedAt: new Date(),
      completedAt: null,
      testResult: null,
      error: null,
    };

    this.savePromotionRecord(orgId, record);
    this.logger.log(
      `开始推进: ${from} → ${to}, 版本=${version}, 工作流=${workflowId}`
    );

    // 5. 模拟部署到目标环境
    await this.envManager.updateEnvironmentStatus(orgId, to, "deploying", version);
    await this.envManager.setWorkflowId(orgId, to, workflowId);

    // 模拟部署耗时（实际应调用 CI/CD）
    await this.delay(500);

    // 6. 运行环境测试
    try {
      const testResult = await this.runEnvironmentTests(orgId, to);
      record.testResult = testResult;

      if (!testResult.passed) {
        record.status = "failed";
        record.error = `测试失败: ${testResult.failedTests}/${testResult.totalTests} 个未通过`;
        record.completedAt = new Date();
        this.savePromotionRecord(orgId, record);
        await this.envManager.updateEnvironmentStatus(orgId, to, "failed");
        this.sendNotification(orgId, `推进失败: ${from} → ${to}`, record.error, "critical");
        return record;
      }

      // 7. 检查是否需要人工审批
      if (toEnv.config.requireManualApproval) {
        record.status = "pending";
        this.savePromotionRecord(orgId, record);
        this.logger.log(
          `环境 ${to} 需要人工审批，推进暂停`
        );
        this.sendNotification(
          orgId,
          `推进等待审批: ${from} → ${to}`,
          `版本 ${version} 已部署到 ${toEnv.name}，等待人工审批`,
          "warning"
        );
        return record;
      }

      // 8. 推进完成
      record.status = "completed";
      record.completedAt = new Date();
      this.savePromotionRecord(orgId, record);
      await this.envManager.updateEnvironmentStatus(orgId, to, "ready", version);

      this.logger.log(`推进完成: ${from} → ${to}, 版本=${version}`);
      this.sendNotification(
        orgId,
        `推进完成: ${from} → ${to}`,
        `版本 ${version} 已成功推进到 ${toEnv.name}`,
        "info"
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      record.status = "failed";
      record.error = errorMsg;
      record.completedAt = new Date();
      this.savePromotionRecord(orgId, record);
      await this.envManager.updateEnvironmentStatus(orgId, to, "failed");
      this.logger.error(`推进异常: ${from} → ${to}`, errorMsg);
      this.sendNotification(orgId, `推进异常: ${from} → ${to}`, errorMsg, "critical");
    }

    return record;
  }

  /**
   * 处理 PR merge 后的自动推进流程
   * PR 合并后自动部署到 development 环境 → 运行测试 → 根据配置自动推进
   *
   * @param workflowId 关联的工作流 ID
   * @param orgId 组织 ID
   */
  async onPrMerged(workflowId: string, orgId: string): Promise<void> {
    this.logger.log(`PR merged 触发自动推进: workflow=${workflowId}, org=${orgId}`);

    // 确保环境已初始化
    await this.envManager.initializeEnvironments(orgId);

    const devEnv = await this.envManager.getEnvironment(orgId, "development");
    if (!devEnv) {
      this.logger.error(`development 环境不存在，无法自动部署`);
      return;
    }

    // 模拟部署到 development
    const version = `v${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    await this.envManager.updateEnvironmentStatus(orgId, "development", "deploying", version);
    await this.envManager.setWorkflowId(orgId, "development", workflowId);

    // 等待部署完成
    await this.delay(300);

    // 运行 development 环境测试
    const devTestResult = await this.runEnvironmentTests(orgId, "development");
    await this.envManager.recordTestResult(orgId, "development", devTestResult);

    if (!devTestResult.passed) {
      this.logger.warn(`Development 环境测试失败，中断自动推进`);
      return;
    }

    // development 就绪，检查是否自动推进到 staging
    const { canPromote, reason } = await this.canPromote(orgId, "development");
    if (!canPromote) {
      this.logger.log(`暂不推进到 staging: ${reason}`);
      return;
    }

    const nextEnv = getNextEnvironment("development");
    if (nextEnv && devEnv.config.autoPromote) {
      try {
        await this.promote(workflowId, orgId, "development", nextEnv);
      } catch (err) {
        this.logger.error(
          `自动推进到 ${nextEnv} 失败: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  /**
   * 运行指定环境的测试
   *
   * 当前为模拟实现（无真实 CI/CD 集成），通过检查环境状态和配置生成模拟结果。
   * 后续可替换为真实的 GitHub Actions / Jenkins 集成。
   *
   * @param orgId 组织 ID
   * @param envType 环境类型
   * @returns 测试结果
   */
  async runEnvironmentTests(
    orgId: string,
    envType: EnvironmentType
  ): Promise<TestResult> {
    const env = await this.envManager.getEnvironment(orgId, envType);
    if (!env) {
      throw new Error(`环境不存在: ${envType}`);
    }

    // 标记为测试中
    await this.envManager.updateEnvironmentStatus(orgId, envType, "testing");

    // 模拟测试执行时间
    const testDuration = envType === "production" ? 2.5 : 1.0;
    await this.delay(Math.floor(testDuration * 1000));

    // 模拟测试结果：基于环境配置和当前状态生成
    const totalTests = envType === "development" ? 15 : envType === "staging" ? 45 : 80;
    const failedTests = env.status === "ready" ? 0 : Math.floor(Math.random() * 3);
    const passed = failedTests === 0;

    const result: TestResult = {
      passed,
      totalTests,
      passedTests: totalTests - failedTests,
      failedTests,
      duration: testDuration,
      output: passed
        ? `所有 ${totalTests} 个测试通过`
        : `${failedTests} 个测试失败：
  ❌ health_check_test.go:42 - 健康检查超时
  ❌ api_integration_test.go:128 - API 响应格式不匹配`,
      completedAt: new Date(),
    };

    this.logger.log(
      `环境 ${envType}(${orgId}) 测试${passed ? "通过" : "失败"}: ${result.passedTests}/${result.totalTests}`
    );

    return result;
  }

  /**
   * 检查是否可以从指定环境推进到下一环境
   *
   * 检查项：
   * 1. 源环境是否存在且就绪
   * 2. 是否有下一个环境
   * 3. 目标环境是否空闲
   * 4. 是否已经有进行中的推进
   *
   * @param orgId 组织 ID
   * @param from 源环境类型
   * @returns 是否可推进及原因
   */
  async canPromote(
    orgId: string,
    from: EnvironmentType
  ): Promise<{ canPromote: boolean; reason?: string }> {
    // 检查源环境
    const fromEnv = await this.envManager.getEnvironment(orgId, from);
    if (!fromEnv) {
      return { canPromote: false, reason: `环境 ${from} 不存在` };
    }
    if (fromEnv.status !== "ready") {
      return { canPromote: false, reason: `环境 ${from} 状态为 ${fromEnv.status}，非就绪状态` };
    }
    if (!fromEnv.currentVersion) {
      return { canPromote: false, reason: `环境 ${from} 无已部署版本` };
    }

    // 检查下一个环境
    const to = getNextEnvironment(from);
    if (!to) {
      return { canPromote: false, reason: `环境 ${from} 已是最终环境` };
    }

    const toEnv = await this.envManager.getEnvironment(orgId, to);
    if (!toEnv) {
      return { canPromote: false, reason: `目标环境 ${to} 不存在` };
    }

    // 检查是否有进行中的推进
    const history = this.promotionHistory.get(orgId) ?? [];
    const inProgress = history.find(
      (r) =>
        r.fromEnvironment === from &&
        r.toEnvironment === to &&
        r.status === "in_progress"
    );
    if (inProgress) {
      return { canPromote: false, reason: `已有进行中的推进: ${from} → ${to}` };
    }

    // 检查目标环境状态
    if (toEnv.status === "deploying" || toEnv.status === "testing") {
      return {
        canPromote: false,
        reason: `目标环境 ${to} 状态为 ${toEnv.status}，请等待完成`,
      };
    }

    return { canPromote: true };
  }

  // ==========================================================================
  // 查询方法
  // ==========================================================================

  /**
   * 获取组织的推进历史
   * @param orgId 组织 ID
   * @param limit 返回记录数上限（默认 50）
   * @returns 推进记录列表（按时间倒序）
   */
  async getPromotionHistory(
    orgId: string,
    limit: number = 50
  ): Promise<PromotionRecord[]> {
    const history = this.promotionHistory.get(orgId) ?? [];
    return history
      .slice()
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(0, Math.min(limit, 100));
  }

  /**
   * 获取指定推进记录
   * @param orgId 组织 ID
   * @param promotionId 推进记录 ID
   * @returns 推进记录，不存在则返回 null
   */
  async getPromotionRecord(
    orgId: string,
    promotionId: string
  ): Promise<PromotionRecord | null> {
    const history = this.promotionHistory.get(orgId) ?? [];
    return history.find((r) => r.id === promotionId) ?? null;
  }

  // ==========================================================================
  // 内部方法
  // ==========================================================================

  /**
   * 保存（更新）推进记录到内存历史
   */
  private savePromotionRecord(orgId: string, record: PromotionRecord): void {
    let history = this.promotionHistory.get(orgId);
    if (!history) {
      history = [];
      this.promotionHistory.set(orgId, history);
    }

    const idx = history.findIndex((r) => r.id === record.id);
    if (idx >= 0) {
      history[idx] = record;
    } else {
      history.push(record);
    }
  }

  /**
   * 发送通知（若 NotificationService 可用）
   */
  private async sendNotification(
    orgId: string,
    title: string,
    message: string,
    severity: "info" | "warning" | "critical" = "info"
  ): Promise<void> {
    if (!this.notificationService) return;

    try {
      await this.notificationService.send({
        organizationId: orgId,
        type: "report_ready",
        title: `[Autopilot] ${title}`,
        message,
        severity,
      });
    } catch (err) {
      this.logger.warn(`发送通知失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * 异步延迟（模拟 CI/CD 耗时）
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
