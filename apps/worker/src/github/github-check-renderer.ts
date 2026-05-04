import {
  GITHUB_CHECK_NAME,
  GitHubCheckConclusion,
  MergeRecommendation
} from "@shipguard/shared";
import { AnalysisReportRecord } from "../persistence/worker-store.port";

const CHECK_MARKDOWN_LIMIT = 60_000;

export interface GithubCheckOutput {
  title: string;
  summary: string;
  text: string;
}

export function checkConclusionForRecommendation(
  recommendation: MergeRecommendation
): GitHubCheckConclusion {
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

  const findings = report.findings.slice(0, 5).map((finding, index) =>
    [
      `${index + 1}. **${finding.title}** (${finding.severity})`,
      finding.file_path ? `   - File: \`${finding.file_path}\`` : null,
      `   - ${finding.description}`,
      finding.recommendation
        ? `   - Recommendation: ${finding.recommendation}`
        : null
    ]
      .filter(Boolean)
      .join("\n")
  );
  const missingTests = report.missingTests.slice(0, 5).map((missingTest, index) =>
    `${index + 1}. **${missingTest.area}**: ${missingTest.suggested_test}`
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

  const text = truncateMarkdown(
    [
      "## Findings",
      findings.length > 0 ? findings.join("\n") : "No findings reported.",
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
