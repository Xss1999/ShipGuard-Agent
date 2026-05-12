import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req,
  Res,
  HttpException,
  HttpStatus
} from "@nestjs/common";
import { Request, Response } from "express";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller()
export class ExportController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  /**
   * 导出单个报告
   * GET /api/v1/reports/:reportId/export?format=json|csv
   */
  @Get("/api/v1/reports/:reportId/export")
  @RequirePermission("report:read")
  async exportReport(
    @Param("reportId") reportId: string,
    @Query("format") format: string,
    @Req() request: Request,
    @Res() response: Response
  ): Promise<void> {
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new HttpException("Report not found", HttpStatus.NOT_FOUND);
    }

    const fmt = (format ?? "json").toLowerCase();

    if (fmt === "csv") {
      const csv = this.reportToCsv([report]);
      this.sendCsv(response, csv, `report-${reportId}.csv`);
    } else {
      // JSON — 完整报告数据
      const json = JSON.stringify(report, null, 2);
      response.setHeader("Content-Type", "application/json");
      response.setHeader("Content-Disposition", `attachment; filename="report-${reportId}.json"`);
      response.send(json);
    }
  }

  /**
   * 批量导出组织报告列表
   * GET /api/v1/orgs/:orgId/reports/export?format=csv
   */
  @Get("/api/v1/orgs/:orgId/reports/export")
  @RequirePermission("report:read")
  async exportOrgReports(
    @Param("orgId") orgId: string,
    @Query("format") format: string,
    @Res() response: Response,
    @Query("risk_level") riskLevel?: string,
    @Query("repository_id") repositoryId?: string
  ): Promise<void> {
    const result = await this.store.listAnalysisReports(orgId, {
      riskLevel: riskLevel ?? undefined,
      repositoryId: repositoryId ?? undefined,
      limit: 1000 // 导出最大条数
    });

    const fmt = (format ?? "csv").toLowerCase();
    const rows = result.items.map((row: any) => ({
      id: row.id,
      risk_level: row.riskLevel,
      recommendation: row.recommendation,
      summary: row.summary,
      finding_count: row.findingCount,
      generated_at: row.generatedAt instanceof Date ? row.generatedAt.toISOString() : row.generatedAt,
      repository_full_name: row.repositoryFullName,
      pull_request_number: row.pullRequestNumber,
      pull_request_title: row.pullRequestTitle,
      pull_request_state: row.pullRequestState
    }));

    if (fmt === "json") {
      const json = JSON.stringify(rows, null, 2);
      response.setHeader("Content-Type", "application/json");
      response.setHeader("Content-Disposition", `attachment; filename="reports-${orgId}.json"`);
      response.send(json);
    } else {
      const csv = this.reportToCsv(rows);
      this.sendCsv(response, csv, `reports-${orgId}.csv`);
    }
  }

  /** 将报告行转为 CSV */
  private reportToCsv(rows: any[]): string {
    if (rows.length === 0) return "";
    const headers = Object.keys(rows[0]);
    const lines = [
      headers.map(escapeCsvField).join(","),
      ...rows.map((row) =>
        headers.map((h) => escapeCsvField(String(row[h] ?? ""))).join(",")
      )
    ];
    return lines.join("\n");
  }

  /** 发送 CSV 下载响应 */
  private sendCsv(response: Response, csv: string, filename: string): void {
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    // 添加 BOM 以便 Excel 正确识别 UTF-8
    response.send("\uFEFF" + csv);
  }
}

/** CSV 字段转义 */
function escapeCsvField(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
