import { AnalysisFindingDto } from "@shipguard/shared";

/** 增量 diff 计算的结果 */
export interface IncrementalDiffResult {
  /** 自上次分析以来变更的文件 */
  changedFiles: string[];
  /** 自上次分析以来未变更的文件 */
  unchangedFiles: string[];
  /** 来自上次报告的、针对未变更文件的可复用 findings */
  reusedFindings: AnalysisFindingDto[];
  /** 来自上次报告的、针对变更文件的被取代 findings */
  supersededFindings: AnalysisFindingDto[];
}

/**
 * 对比当前 PR 文件与上次报告，计算增量 diff。
 * 返回哪些文件需要重新分析，哪些 findings 可以复用。
 */
export function computeIncrementalDiff(
  currentFiles: string[],
  previousFindings: AnalysisFindingDto[],
  compareFiles: Array<{ filename: string; status: string }>,
): IncrementalDiffResult {
  // 本次推送中修改过的文件（来自 compare API）
  const modifiedInPush = new Set(
    compareFiles
      .filter((f) => f.status !== "removed")
      .map((f) => f.filename),
  );

  // 当前变更文件中去掉本次推送未修改的 = 未变更文件
  const unchangedFiles = currentFiles.filter((f) => !modifiedInPush.has(f));
  const changedFiles = currentFiles.filter((f) => modifiedInPush.has(f));

  // 拆分上次 findings：未变更文件的保留，变更文件的丢弃
  const reusedFindings: AnalysisFindingDto[] = [];
  const supersededFindings: AnalysisFindingDto[] = [];

  for (const finding of previousFindings) {
    if (finding.file_path && unchangedFiles.includes(finding.file_path)) {
      reusedFindings.push({ ...finding });
    } else {
      supersededFindings.push(finding);
    }
  }

  return { changedFiles, unchangedFiles, reusedFindings, supersededFindings };
}

/**
 * 将增量分析的新 findings 与复用的 findings 合并。
 * 新 findings 会覆盖同一文件的复用 findings。
 */
export function mergeIncrementalFindings(
  reusedFindings: AnalysisFindingDto[],
  newFindings: AnalysisFindingDto[],
): AnalysisFindingDto[] {
  // 新 findings 覆盖了哪些文件
  const newFindingPaths = new Set(
    newFindings.filter((f) => f.file_path).map((f) => f.file_path!),
  );

  // 只保留未被新分析覆盖的文件的复用 findings
  const keptReused = reusedFindings.filter(
    (f) => !f.file_path || !newFindingPaths.has(f.file_path),
  );

  return [...keptReused, ...newFindings];
}
