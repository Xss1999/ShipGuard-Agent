import { Inject, Injectable, Logger } from "@nestjs/common";
import { SHIPGUARD_STORE, ShipGuardStore } from "./persistence/shipguard-store.port";
import { MemoryCrystallizer } from "./memory-crystallizer.service";

const POSITIVE_FEEDBACKS = new Set(["accepted_recommendation", "useful"]);

@Injectable()
export class RuleCandidateGenerator {
  private readonly logger = new Logger(RuleCandidateGenerator.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly memoryCrystallizer: MemoryCrystallizer
  ) {}

  async generateFromFeedback(
    organizationId: string,
    reportId: string,
    findingIndex: number,
    feedback: string
  ): Promise<void> {
    if (POSITIVE_FEEDBACKS.has(feedback)) {
      const report = await this.store.getAnalysisReport(reportId);
      if (!report) { await this.tryCrystallize(organizationId, reportId); return; }

      const finding = (report.findings as any[])[findingIndex];
      if (!finding) { await this.tryCrystallize(organizationId, reportId); return; }

      const category = finding.category as string;
      const filePath = finding.file_path as string | null;
      const filePathPattern = this.extractPattern(filePath);
      const severity = finding.severity as string;

      const similar = await this.store.findAcceptedFindingsByCategory(
        organizationId,
        category,
        filePathPattern
      );

      if (similar.length < 2) { await this.tryCrystallize(organizationId, reportId); return; }

      const existingRules = await this.store.listRulesByOrganization(organizationId, { source: "auto_generated" });
      const candidateKey = `${category}:${filePathPattern}`;
      const alreadyExists = existingRules.some(
        (r) => (r.autoSource as any)?.candidateKey === candidateKey
      );
      if (alreadyExists) { await this.tryCrystallize(organizationId, reportId); return; }

      const sourceFindings = similar.map((s) => ({
        reportId: s.reportId,
        findingIndex: s.findingIndex,
        title: s.findingTitle,
        filePath: s.filePath,
        severity: s.severity
      }));

      const name = `Auto: ${category.replace(/_/g, " ")} in ${filePathPattern || "any file"}`;
      const description = `Automatically suggested based on ${similar.length} accepted findings in category "${category}".`;
      const content = [
        `Category: ${category}`,
        `File pattern: ${filePathPattern || "*"}`,
        `Severity: ${severity}`,
        `Observation: Repeatedly flagged in ${similar.length} reports.`,
        `Files affected: ${[...new Set(sourceFindings.map((s) => s.filePath).filter(Boolean))].join(", ")}`,
        ``,
        `Recommendation: Review changes matching this pattern carefully for ${category} issues.`
      ].join("\n");

      await this.store.createRule({
        organizationId,
        name,
        description,
        content,
        severity,
        ruleType: "auto_generated",
        enabled: false,
        source: "auto_generated",
        autoSource: {
          candidateKey,
          sourceFindings,
          generatedFrom: { reportId, findingIndex, category, filePathPattern },
          findingCount: similar.length
        },
        createdBy: "system"
      });

      await this.store.appendAuditLog({
        organizationId,
        actorType: "system",
        action: "rule_candidate.generated",
        resourceType: "rule",
        resourceId: candidateKey,
        metadata: { category, filePathPattern, findingCount: similar.length }
      });

      this.logger.log(`Generated rule candidate: ${name} (${similar.length} findings)`);
    }

    await this.tryCrystallize(organizationId, reportId);
  }

  private async tryCrystallize(organizationId: string, reportId: string): Promise<void> {
    try {
      await this.memoryCrystallizer.crystallizeFromFindings(organizationId, reportId);
    } catch (err) {
      this.logger.error(`Memory crystallization failed`, err);
    }
  }

  private extractPattern(filePath: string | null): string {
    if (!filePath) return "";
    const parts = filePath.split("/");
    if (parts.length <= 2) return filePath;
    const dir = parts.slice(0, -1).join("/");
    const ext = parts[parts.length - 1].split(".").pop() ?? "";
    return ext ? `${dir}/*.${ext}` : `${dir}/*`;
  }
}
