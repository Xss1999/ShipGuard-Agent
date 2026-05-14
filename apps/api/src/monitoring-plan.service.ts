import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { SHIPGUARD_STORE, ShipGuardStore, ReleaseReportRecord, MonitoringPlanRecord } from "./persistence/shipguard-store.port";

@Injectable()
export class MonitoringPlanService {
  private readonly logger = new Logger(MonitoringPlanService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 获取 release 的独立 monitoring plan
   * 如果不存在，从 release report 的 monitoringPlan JSONB 中生成
   */
  async getMonitoringPlan(releaseId: string): Promise<MonitoringPlanRecord | null> {
    // 1. 获取 release report
    const report = await this.store.getReleaseReport(releaseId);
    if (!report) return null;

    // 2. 尝试从 store 获取独立的 monitoring plan
    const existing = await this.store.getMonitoringPlanRecord(report.id);
    if (existing) return existing;

    // 3. 如果不存在，从 report 的 monitoringPlan 生成
    return this.generateFromReport(report);
  }

  /**
   * 从 release report 的 monitoringPlan JSONB 生成独立记录
   */
  private async generateFromReport(report: ReleaseReportRecord): Promise<MonitoringPlanRecord | null> {
    const monitoringPlan = report.monitoringPlan as unknown[];
    if (!monitoringPlan || !Array.isArray(monitoringPlan) || monitoringPlan.length === 0) {
      return null;
    }

    const record: Omit<MonitoringPlanRecord, "createdAt" | "updatedAt"> = {
      id: `mp_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      releaseReportId: report.id,
      organizationId: report.organizationId,
      metrics: monitoringPlan,
      alerts: [],
      dashboards: [],
      owners: []
    };

    return this.store.saveMonitoringPlanRecord(record);
  }
}
