// ============================================================================
// Controlled Auto-Merge — 类型定义（已迁移至 @shipguard/shared）
// 本文件保留为兼容性重导出，所有类型实际定义在 @shipguard/shared 中
// ============================================================================

export {
  // 合入方法
  type MergeMethod,
  // 状态
  type AutoMergeStatus,
  AUTO_MERGE_STATUSES,
  // 记录
  type AutoMergeConfigRecord,
  type AutoMergeLogRecord,
  // 检查/评估
  type AutoMergeCheckResult,
  type AutoMergeEvaluation,
  // 函数
  getDefaultAutoMergeConfig,
  isRiskWithinThreshold,
  isValidMergeMethod,
  isTerminalAutoMergeStatus,
  // 常量
  RISK_WEIGHT,
} from "@shipguard/shared";
