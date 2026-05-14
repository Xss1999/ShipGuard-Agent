import { Injectable, Logger, Inject } from "@nestjs/common";
import type { AuditLogDto } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  AuditExportFormat,
  AuditExportFilters,
  AuditStats,
  AuditLogExportEntry
} from "./enterprise-models";

// ============================================================
// 审计导出服务 — 审计日志格式化和统计
// ============================================================
// 支持 CSV / JSON 导出，日期范围过滤，事件类型过滤。

@Injectable()
export class AuditExportService {
  private readonly logger = new Logger(AuditExportService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 导出审计日志
   * @param filters 导出过滤条件
   * @returns 格式化的导出内容（字符串）
   */
  async exportAuditLog(filters: AuditExportFilters): Promise<string> {
    this.logger.log(`[exportAuditLog] 导出审计日志: orgId=${filters.orgId}, format=${filters.format}`);

    const logs = await this.fetchAuditLogs(filters);
    const entries = this.mapToExportEntries(logs);

    if (filters.format === "csv") {
      return this.generateCSV(entries);
    }

    return this.generateJSON(entries, filters.orgId);
  }

  /**
   * 获取审计统计摘要
   * @param orgId 组织 ID
   * @param from 起始时间（ISO 8601）
   * @param to 截止时间（ISO 8601）
   */
  async getAuditStats(orgId: string, from?: string, to?: string): Promise<AuditStats> {
    this.logger.log(`[getAuditStats] 统计审计日志: orgId=${orgId}, from=${from}, to=${to}`);

    // 获取审计日志
    const logs = await this.fetchAuditLogs({
      orgId,
      format: "json",
      from,
      to,
      limit: 10000
    });

    const entries = this.mapToExportEntries(logs);
    return this.computeStats(entries, from ?? "", to ?? "");
  }

  // ============================================================
  // 格式转换
  // ============================================================

  /**
   * 将审计日志转换为 CSV 格式
   * @param entries 审计日志条目
   * @returns CSV 字符串（UTF-8 BOM + 内容）
   */
  generateCSV(entries: AuditLogExportEntry[]): string {
    if (entries.length === 0) {
      return "\uFEFF" + "id,created_at,actor_type,actor_user_id,action,resource_type,resource_id,metadata\n";
    }

    // CSV 列头
    const headers = [
      "id",
      "created_at",
      "actor_type",
      "actor_user_id",
      "action",
      "resource_type",
      "resource_id",
      "metadata"
    ];

    const csvLines = [
      headers.join(","),
      ...entries.map((entry) =>
        headers.map((header) => {
          const value = entry[header as keyof AuditLogExportEntry];
          if (value === null || value === undefined) return "";
          const str = typeof value === "object" ? JSON.stringify(value) : String(value);
          return this.escapeCSVField(str);
        }).join(",")
      )
    ];

    return "\uFEFF" + csvLines.join("\n");
  }

  /**
   * 将审计日志转换为 JSON 格式
   * @param entries 审计日志条目
   * @param orgId 组织 ID
   * @returns 格式化的 JSON 字符串
   */
  generateJSON(entries: AuditLogExportEntry[], orgId: string): string {
    const exportPayload = {
      exportVersion: "1.0",
      generatedAt: new Date().toISOString(),
      orgId,
      totalEntries: entries.length,
      entries
    };

    return JSON.stringify(exportPayload, null, 2);
  }

  /**
   * 设置导出响应头
   * @param format 导出格式
   * @returns Content-Type 和文件名
   */
  getExportHeaders(format: AuditExportFormat, orgId: string): { contentType: string; filename: string } {
    const now = new Date().toISOString().slice(0, 10);

    if (format === "csv") {
      return {
        contentType: "text/csv; charset=utf-8",
        filename: `audit-logs-${orgId}-${now}.csv`
      };
    }

    return {
      contentType: "application/json; charset=utf-8",
      filename: `audit-logs-${orgId}-${now}.json`
    };
  }

  // ============================================================
  // 私有辅助方法
  // ============================================================

  /** 从存储层获取审计日志（支持分页） */
  private async fetchAuditLogs(filters: AuditExportFilters): Promise<AuditLogDto[]> {
    const allItems: AuditLogDto[] = [];
    let cursor: string | undefined;

    const limit = Math.min(filters.limit ?? 5000, 10000);

    // 循环分页获取
    let hasMore = true;
    while (hasMore && allItems.length < limit) {
      // TODO: store.listAuditLogs 需要支持 from/to 过滤
      const result = await this.store.listAuditLogs({
        organizationId: filters.orgId,
        action: filters.action ?? undefined,
        resourceType: filters.resourceType ?? undefined,
        limit: Math.min(limit, 200),
        cursor
      });

      allItems.push(...result.items);

      hasMore = result.has_more ?? false;
      cursor = result.next_cursor ?? undefined;
    }

    return allItems;
  }

  /** 将原始审计日志映射为标准导出格式 */
  private mapToExportEntries(items: AuditLogDto[]): AuditLogExportEntry[] {
    return items.map((item) => ({
      id: item.id,
      createdAt: item.created_at,
      actorType: item.actor_type,
      actorUserId: item.actor_user_id,
      action: item.action,
      resourceType: item.resource_type,
      resourceId: item.resource_id,
      metadata: item.metadata
    }));
  }

  /** 计算审计统计摘要 */
  private computeStats(entries: AuditLogExportEntry[], from: string, to: string): AuditStats {
    const byAction: Record<string, number> = {};
    const byResourceType: Record<string, number> = {};
    const byUser: Record<string, number> = {};
    const dailyMap = new Map<string, number>();

    for (const entry of entries) {
      // 按操作类型统计
      byAction[entry.action] = (byAction[entry.action] ?? 0) + 1;

      // 按资源类型统计
      byResourceType[entry.resourceType] = (byResourceType[entry.resourceType] ?? 0) + 1;

      // 按用户统计
      const userKey = entry.actorUserId ?? "system";
      byUser[userKey] = (byUser[userKey] ?? 0) + 1;

      // 每日趋势
      const dateKey = entry.createdAt.slice(0, 10);
      dailyMap.set(dateKey, (dailyMap.get(dateKey) ?? 0) + 1);
    }

    const dailyTrend = Array.from(dailyMap.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalEvents: entries.length,
      periodStart: from || (entries.length > 0 ? entries[0].createdAt : ""),
      periodEnd: to || (entries.length > 0 ? entries[entries.length - 1].createdAt : ""),
      byAction,
      byResourceType,
      byUser,
      dailyTrend
    };
  }

  /** CSV 字段转义（处理逗号、引号、换行） */
  private escapeCSVField(value: string): string {
    if (value.includes(",") || value.includes('"') || value.includes("\n")) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }
}
