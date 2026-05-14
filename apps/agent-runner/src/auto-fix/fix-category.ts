/**
 * 可自动修复的类别
 */
export const FIX_CATEGORIES = [
  "lint_fix",         // ESLint/Prettier 问题修复
  "formatting",       // 代码格式化
  "type_error",       // 简单类型错误（null check、类型断言）
  "doc_sync",         // 文档/注释同步
  "small_dep_upgrade", // 小版本依赖升级
  "missing_tests",    // 缺失的单元测试补充
  "low_risk_config"   // 低风险配置修正
] as const;

export type FixCategory = (typeof FIX_CATEGORIES)[number];

/**
 * 不可自动修复的路径黑名单（硬编码不可绕过）
 */
export const FIX_BLACKLIST_PATHS: RegExp[] = [
  /^payment\//i,
  /^auth\//i,
  /^security\//i,
  /^billing\//i,
  /^refund\//i,
  /migration/i,
  /production\./i,
  /\.env\.production$/i,
];

/**
 * 检查 finding 是否可以自动修复
 */
export function canAutoFix(input: {
  severity: string;
  category: string;
  filePath: string | null;
  fixCategory?: FixCategory;
}): { allowed: boolean; reason?: string } {
  // 1. severity > medium → not allowed
  if (input.severity === "critical" || input.severity === "high") {
    return { allowed: false, reason: `severity ${input.severity} exceeds medium threshold` };
  }
  // 2. file path in blacklist → not allowed
  if (input.filePath) {
    for (const pattern of FIX_BLACKLIST_PATHS) {
      if (pattern.test(input.filePath)) {
        return { allowed: false, reason: `path "${input.filePath}" is in blacklist` };
      }
    }
  }
  // 3. category must be in fix categories
  if (input.fixCategory && !FIX_CATEGORIES.includes(input.fixCategory)) {
    return { allowed: false, reason: `category "${input.fixCategory}" is not a fixable category` };
  }
  return { allowed: true };
}

/**
 * Auto Fix 约束
 */
export const AUTO_FIX_CONSTRAINTS = {
  maxFilesChanged: 10,
  maxDiffLines: 500,
} as const;
