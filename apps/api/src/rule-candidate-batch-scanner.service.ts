import { Inject, Injectable, Logger } from "@nestjs/common";
import { SHIPGUARD_STORE, ShipGuardStore } from "./persistence/shipguard-store.port";

@Injectable()
export class RuleCandidateBatchScannerService {
  private readonly logger = new Logger(RuleCandidateBatchScannerService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  async scanOrganization(organizationId: string): Promise<number> {
    const acceptedFindings = await this.store.findAcceptedFindingsByCategory(
      organizationId,
      "",
      ""
    );

    const groups = new Map<string, typeof acceptedFindings>();
    for (const f of acceptedFindings) {
      const pattern = this.extractPattern(f.filePath);
      const key = `${f.severity}:${pattern}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(f);
    }

    const existingRules = await this.store.listRulesByOrganization(organizationId, { source: "auto_generated" });
    const existingKeys = new Set(existingRules.map((r) => (r.autoSource as any)?.candidateKey));

    let created = 0;
    for (const [key, findings] of groups) {
      if (findings.length < 2) continue;
      if (existingKeys.has(key)) continue;

      const severity = findings[0].severity;
      const filePathPattern = key.split(":").slice(1).join(":");

      const sourceFindings = findings.map((s) => ({
        reportId: s.reportId,
        findingIndex: s.findingIndex,
        title: s.findingTitle,
        filePath: s.filePath,
        severity: s.severity
      }));

      const name = `Auto: repeated findings in ${filePathPattern || "any file"}`;
      const description = `Batch-scanned rule candidate based on ${findings.length} accepted findings.`;

      await this.store.createRule({
        organizationId,
        name,
        description,
        content: `File pattern: ${filePathPattern || "*"}\nSeverity: ${severity}\nObservation: Repeatedly flagged in ${findings.length} reports.\n\nRecommendation: Review changes matching this pattern carefully.`,
        severity,
        ruleType: "auto_generated",
        enabled: false,
        source: "auto_generated",
        autoSource: {
          candidateKey: key,
          sourceFindings,
          findingCount: findings.length
        },
        createdBy: "system"
      });

      created++;
    }

    if (created > 0) {
      this.logger.log(`Batch scan for org ${organizationId}: generated ${created} rule candidates`);
    }

    return created;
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
