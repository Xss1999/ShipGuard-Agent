import {
  GITHUB_CHECK_NAME,
  GitHubCheckConclusion,
  MergeRecommendation,
  RiskLevel
} from "@shipguard/shared";
import { AnalysisReportRecord } from "../persistence/worker-store.port";

const CHECK_MARKDOWN_LIMIT = 60_000;

export interface GithubCheckOutput {
  title: string;
  summary: string;
  text: string;
}

export function checkConclusionForRecommendation(
  recommendation: MergeRecommendation,
  options: { failOnHighRisk?: boolean; riskLevel?: RiskLevel } = {}
): GitHubCheckConclusion {
  if (
    options.failOnHighRisk &&
    (options.riskLevel === "high" || options.riskLevel === "critical")
  ) {
    return "failure";
  }
  if (recommendation === "safe_to_merge") {
    return "success";
  }
  if (recommendation === "blocker") {
    return "failure";
  }
  return "neutral";
}

export function renderGithubCheckOutput(
  report: AnalysisReportRecord,
  detailsUrl: string
): GithubCheckOutput {
  const summary = truncateMarkdown(
    [
      `## ${GITHUB_CHECK_NAME}`,
      "",
      report.summary,
      "",
      `- Risk: **${report.riskLevel}**`,
      `- Recommendation: **${report.recommendation}**`,
      `- Report: ${detailsUrl}`
    ].join("\n")
  );

  const findings = report.findings.slice(0, 5).map((finding, index) => {
    const categoryTag = finding.category ? ` [${finding.category}]` : "";
    const confidenceTag = typeof finding.confidence === "number"
      ? ` (${Math.round(finding.confidence * 100)}% confidence)`
      : "";
    const lowConfidence = typeof finding.confidence === "number" && finding.confidence < 0.5
      ? " ⚠ Low confidence"
      : "";
    return [
      `${index + 1}. **${categoryTag}${finding.title}** — ${finding.severity}${confidenceTag}${lowConfidence}`,
      finding.file_path ? `   - File: \`${finding.file_path}\`` : null,
      `   - ${finding.description}`,
      finding.recommendation
        ? `   - Recommendation: ${finding.recommendation}`
        : null
    ]
      .filter(Boolean)
      .join("\n");
  });
  const missingTests = report.missingTests.slice(0, 5).map((missingTest, index) =>
    `${index + 1}. **${missingTest.area}**: ${missingTest.suggested_test}`
  );
  const templateRuleMatches = report.evidencePack.template_rules?.matches ?? [];
  const templateRuleLines = templateRuleMatches.slice(0, 5).map((match, index) =>
    [
      `${index + 1}. **${match.rule_id}** (${match.severity})`,
      `   - File: \`${match.file_path}\``,
      `   - ${match.evidence}`,
      `   - Recommendation: ${match.recommendation}`
    ].join("\n")
  );

  const checkRuns = report.evidencePack.ci.check_runs.slice(0, 8).map((check) => {
    const name = stringValue(check.name, "unnamed check");
    const conclusion = stringValue(check.conclusion, stringValue(check.status, "unknown"));
    return `- ${name}: ${conclusion}`;
  });
  const unverifiedAreas = report.evidencePack.unverified_areas
    .slice(0, 8)
    .map((area) => {
      const type = stringValue(area.type, "unverified");
      const filePath = stringValue(area.file_path, "unknown path");
      return `- ${type}: ${filePath}`;
    });

  const changeGraph = report.evidencePack.change_graph;
  const changeGraphLines: string[] = [];
  if (changeGraph && typeof changeGraph === "object") {
    const cg = changeGraph as unknown as Record<string, unknown>;
    const riskSignals = asArray(cg.risk_signals);
    const highRiskPaths = asArray(cg.high_risk_paths);
    const testSignals = asArray(cg.test_signals);

    const owners = asArray(cg.owners);
    if (owners.length > 0) {
      changeGraphLines.push("### Code Owners");
      for (const o of owners.slice(0, 5)) {
        changeGraphLines.push(`- \`${stringValue(o.file_path, "unknown")}\`: ${Array.isArray(o.owners) ? (o.owners as string[]).join(", ") : "unknown"}`);
      }
      if (owners.length > 5) {
        changeGraphLines.push(`- ... and ${owners.length - 5} more`);
      }
      changeGraphLines.push("");
    }

    if (highRiskPaths.length > 0) {
      changeGraphLines.push("### High-Risk Paths");
      for (const match of highRiskPaths.slice(0, 5)) {
        changeGraphLines.push(
          `- \`${stringValue(match.file_path, "unknown")}\`: ${stringValue(match.category, "high-risk")}`
        );
      }
      changeGraphLines.push("");
    }

    if (riskSignals.length > 0) {
      changeGraphLines.push("### Risk Signals");
      const signalCounts = new Map<string, number>();
      for (const signal of riskSignals) {
        const s = stringValue(signal.signal, "");
        signalCounts.set(s, (signalCounts.get(s) ?? 0) + 1);
      }
      for (const [signal, count] of signalCounts) {
        changeGraphLines.push(`- ${signal}: ${count} file(s)`);
      }
      changeGraphLines.push("");
    }

    const sourceWithoutTest = asArray(testSignals).filter(
      (s) => stringValue(s.signal, "") === "source_without_test"
    );
    if (sourceWithoutTest.length > 0) {
      changeGraphLines.push("### Source Without Tests");
      for (const s of sourceWithoutTest.slice(0, 3)) {
        changeGraphLines.push(`- \`${stringValue(s.source_file, "unknown")}\``);
      }
      if (sourceWithoutTest.length > 3) {
        changeGraphLines.push(`- ... and ${sourceWithoutTest.length - 3} more`);
      }
      changeGraphLines.push("");
    }
  }

  const text = truncateMarkdown(
    [
      "## Findings",
      findings.length > 0 ? findings.join("\n") : "No findings reported.",
      "",
      ...changeGraphLines,
      "## Template Rule Matches",
      templateRuleLines.length > 0
        ? templateRuleLines.join("\n")
        : "No template rules matched.",
      "",
      "## Missing Tests",
      missingTests.length > 0
        ? missingTests.join("\n")
        : "No missing tests reported.",
      "",
      "## Verified Checks",
      checkRuns.length > 0 ? checkRuns.join("\n") : "No external checks found.",
      "",
      "## Unverified Areas",
      unverifiedAreas.length > 0
        ? unverifiedAreas.join("\n")
        : "No unverified areas found.",
      "",
      ...(report.uncertaintyNotes && report.uncertaintyNotes.length > 0
        ? [
            "## Uncertainty Notes",
            ...report.uncertaintyNotes.slice(0, 5).map((note, i) =>
              `${i + 1}. ${note.note}\n   Impact: ${note.impact}`
            ),
            ""
          ]
        : []),
      `Full report: ${detailsUrl}`
    ].join("\n")
  );

  return {
    title: GITHUB_CHECK_NAME,
    summary,
    text
  };
}

function truncateMarkdown(value: string): string {
  if (value.length <= CHECK_MARKDOWN_LIMIT) {
    return value;
  }
  return `${value.slice(0, CHECK_MARKDOWN_LIMIT - 80)}\n\n_Report truncated. Open the full report for details._`;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? (value as Record<string, unknown>[])
    : [];
}
