import { Inject, Injectable, Logger } from "@nestjs/common";
import { SHIPGUARD_STORE, ShipGuardStore } from "./persistence/shipguard-store.port";

/** observation → suggestion → confirmation 流程：从已接受的 findings + feedback 生成 memory 候选 */
@Injectable()
export class MemoryCrystallizer {
  private readonly logger = new Logger(MemoryCrystallizer.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /** 从组织内的 accepted findings + feedback 生成 memory 候选 */
  async crystallizeFromFindings(organizationId: string, reportId: string): Promise<void> {
    await Promise.allSettled([
      this.crystallizeRiskPaths(organizationId),
      this.crystallizeReviewPreferences(organizationId),
      this.crystallizeTestPreferences(organizationId),
      this.crystallizeOwnerMappings(organizationId)
    ]);
  }

  /** risk_path: security/migration 类别的 finding 在同一文件路径上出现 ≥3 次 */
  private async crystallizeRiskPaths(organizationId: string): Promise<void> {
    for (const category of ["security", "migration"]) {
      const findings = await this.store.findAcceptedFindingsByCategory(organizationId, category, "");
      const pathMap = new Map<string, typeof findings>();
      for (const f of findings) {
        const path = f.filePath ?? "(unknown)";
        if (!pathMap.has(path)) pathMap.set(path, []);
        pathMap.get(path)!.push(f);
      }

      for (const [filePath, group] of pathMap) {
        if (group.length < 3) continue;

        const confidence = Math.min(0.5 + group.length * 0.1, 1.0);
        if (confidence < 0.6) continue;

        const content = `High-risk file path (${category}): ${filePath}`;
        const exists = await this.isDuplicate(organizationId, "risk_path", content);
        if (exists) continue;

        await this.store.createTeamMemory({
          organizationId,
          memoryType: "risk_path",
          content,
          source: "auto_generated",
          confidence,
          scope: `file:${filePath}`
        });

        this.logger.log(`Crystallized risk_path memory: ${filePath} (${group.length} occurrences, confidence=${confidence.toFixed(2)})`);
      }
    }
  }

  /** review_preference: 某类 finding 被反复 dismiss → 建议降低审查权重 */
  private async crystallizeReviewPreferences(organizationId: string): Promise<void> {
    const { items: reports } = await this.store.listAnalysisReports(organizationId, { limit: 100 });
    const categoryDismissals = new Map<string, number>();

    for (const report of reports) {
      const feedbacks = await this.store.listFindingFeedbackByReport(report.id);
      for (const fb of feedbacks) {
        if (fb.feedback !== "dismissed_recommendation" && fb.feedback !== "not_useful") continue;
        const fullReport = await this.store.getAnalysisReport(report.id);
        if (!fullReport) continue;
        const finding = (fullReport.findings as any[])?.[fb.findingIndex];
        if (!finding?.category) continue;
        const cat = finding.category as string;
        categoryDismissals.set(cat, (categoryDismissals.get(cat) ?? 0) + 1);
      }
    }

    for (const [category, count] of categoryDismissals) {
      if (count < 3) continue;

      const confidence = Math.min(0.5 + count * 0.1, 1.0);
      if (confidence < 0.6) continue;

      const content = `Lower review weight for category "${category}" — repeatedly dismissed (${count} times)`;
      const exists = await this.isDuplicate(organizationId, "review_preference", content);
      if (exists) continue;

      await this.store.createTeamMemory({
        organizationId,
        memoryType: "review_preference",
        content,
        source: "auto_generated",
        confidence,
        scope: `category:${category}`
      });

      this.logger.log(`Crystallized review_preference memory: category=${category} (${count} dismissals, confidence=${confidence.toFixed(2)})`);
    }
  }

  /** test_preference: test_gap 类 finding 在同一模块上反复出现 */
  private async crystallizeTestPreferences(organizationId: string): Promise<void> {
    const findings = await this.store.findAcceptedFindingsByCategory(organizationId, "test_gap", "");
    const moduleMap = new Map<string, typeof findings>();
    for (const f of findings) {
      const module = this.extractModule(f.filePath);
      if (!moduleMap.has(module)) moduleMap.set(module, []);
      moduleMap.get(module)!.push(f);
    }

    for (const [module, group] of moduleMap) {
      if (group.length < 3) continue;

      const confidence = Math.min(0.5 + group.length * 0.1, 1.0);
      if (confidence < 0.6) continue;

      const content = `Test gap hotspot in module "${module}" — ${group.length} accepted findings`;
      const exists = await this.isDuplicate(organizationId, "test_preference", content);
      if (exists) continue;

      await this.store.createTeamMemory({
        organizationId,
        memoryType: "test_preference",
        content,
        source: "auto_generated",
        confidence,
        scope: `module:${module}`
      });

      this.logger.log(`Crystallized test_preference memory: module=${module} (${group.length} occurrences, confidence=${confidence.toFixed(2)})`);
    }
  }

  /** owner_mapping: 从报告中的 CODEOWNERS 数据提取 */
  private async crystallizeOwnerMappings(organizationId: string): Promise<void> {
    const { items: reports } = await this.store.listAnalysisReports(organizationId, { limit: 20 });
    const ownerMap = new Map<string, Set<string>>();

    for (const report of reports) {
      const fullReport = await this.store.getAnalysisReport(report.id);
      if (!fullReport) continue;
      const ep = fullReport.evidencePack as Record<string, unknown> | null;
      const codeowners = ep?.codeowners;
      if (!Array.isArray(codeowners)) continue;
      for (const rule of codeowners as Array<{ pattern: string; owners: string[] }>) {
        const { pattern, owners } = rule;
        if (!pattern || !Array.isArray(owners)) continue;
        if (!ownerMap.has(pattern)) ownerMap.set(pattern, new Set());
        owners.forEach((o: string) => ownerMap.get(pattern)!.add(o));
      }
    }

    for (const [pattern, ownerSet] of ownerMap) {
      const owners = [...ownerSet];
      const content = `CODEOWNERS: ${pattern} → ${owners.join(", ")}`;
      const exists = await this.isDuplicate(organizationId, "owner_mapping", content);
      if (exists) continue;

      await this.store.createTeamMemory({
        organizationId,
        memoryType: "owner_mapping",
        content,
        source: "auto_generated",
        confidence: 1.0,
        scope: `pattern:${pattern}`
      });

      this.logger.log(`Crystallized owner_mapping memory: ${pattern} → ${owners.join(", ")}`);
    }
  }

  /** 检查同类型同内容的 active memory 是否已存在 */
  private async isDuplicate(organizationId: string, memoryType: string, content: string): Promise<boolean> {
    const existing = await this.store.listTeamMemoriesByOrganization(organizationId, { memoryType });
    return existing.some((m) => m.status === "active" && m.content === content);
  }

  /** 从文件路径提取模块名（去文件名，只保留目录层级） */
  private extractModule(filePath: string | null): string {
    if (!filePath) return "(unknown)";
    const parts = filePath.split("/");
    if (parts.length <= 1) return "(root)";
    return parts.slice(0, -1).join("/");
  }
}
