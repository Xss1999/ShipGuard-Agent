export const ANALYSIS_JOB_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "retrying",
  "cancelled"
] as const;

export type AnalysisJobStatus = (typeof ANALYSIS_JOB_STATUSES)[number];

export const GITHUB_PROVIDER = "github" as const;

export type ScmProvider = typeof GITHUB_PROVIDER;

export const GITHUB_CHECK_NAME = "ShipGuard Review" as const;

