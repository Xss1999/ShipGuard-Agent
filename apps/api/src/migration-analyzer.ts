/**
 * Migration 文件检测和风险分析器
 * 扫描 PR diff 中的 migration 文件，评估 backward compatibility、锁表风险、回滚能力
 */

export interface MigrationRisk {
  file_path: string;
  risk_level: "low" | "medium" | "high" | "critical";
  risks: string[];
  has_rollback: boolean;
  estimated_impact: string;
  statements: MigrationStatement[];
}

export interface MigrationStatement {
  type: string;
  table?: string;
  column?: string;
  risk: string;
}

// Migration 目录匹配模式
const MIGRATION_PATTERNS = [
  /prisma\/migrations\//i,
  /db\/migrate\//i,
  /migrations\//i,
  /db\/migrations\//i,
  /knex\/migrations\//i,
  /alembic\/versions\//i,
  /flyway\//i
];

// 危险 SQL 关键字模式
const DANGEROUS_PATTERNS: Array<{
  pattern: RegExp;
  risk: string;
  level: "low" | "medium" | "high" | "critical";
  description: string;
}> = [
  {
    pattern: /\bDROP\s+TABLE\b/i,
    risk: "不可逆操作：删除表将导致数据永久丢失",
    level: "critical",
    description: "DROP TABLE"
  },
  {
    pattern: /\bDROP\s+COLUMN\b/i,
    risk: "不可逆操作：删除列将导致数据永久丢失",
    level: "critical",
    description: "DROP COLUMN"
  },
  {
    pattern: /\bTRUNCATE\s+TABLE?\b/i,
    risk: "不可逆操作：清空表数据",
    level: "critical",
    description: "TRUNCATE TABLE"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bADD\s+.*\bNOT\s+NULL\b(?!.*\bDEFAULT\b)/is,
    risk: "添加 NOT NULL 列但无 DEFAULT 值可能导致锁表或插入失败",
    level: "high",
    description: "ADD NOT NULL without DEFAULT"
  },
  {
    pattern: /\bRENAME\s+(TABLE|COLUMN|TO)\b/i,
    risk: "重命名需要双写期以保持兼容性",
    level: "medium",
    description: "RENAME"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bMODIFY\b.*\bNOT\s+NULL\b/is,
    risk: "修改列为 NOT NULL 可能导致现有数据违反约束",
    level: "high",
    description: "MODIFY to NOT NULL"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bCHANGE\b.*\bTYPE\b/is,
    risk: "更改列类型可能导致数据丢失或转换错误",
    level: "high",
    description: "CHANGE TYPE"
  },
  {
    pattern: /\bADD\s+(UNIQUE\s+)?INDEX\b.*\bCONCURRENTLY\b/i,
    risk: "低风险：并发创建索引不会锁表",
    level: "low",
    description: "CREATE INDEX CONCURRENTLY"
  },
  {
    pattern: /\bADD\s+(UNIQUE\s+)?INDEX\b(?!.*\bCONCURRENTLY\b)/i,
    risk: "创建索引可能导致表锁，对大表影响显著",
    level: "medium",
    description: "CREATE INDEX"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bADD\s+COLUMN\b.*\bDEFAULT\b/is,
    risk: "低风险：添加带默认值的列通常是安全的",
    level: "low",
    description: "ADD COLUMN with DEFAULT"
  },
  {
    pattern: /\bCREATE\s+TABLE\b/i,
    risk: "低风险：创建新表是安全的操作",
    level: "low",
    description: "CREATE TABLE"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bADD\s+CONSTRAINT.*\bFOREIGN\s+KEY\b/is,
    risk: "添加外键约束可能影响写入性能",
    level: "medium",
    description: "ADD FOREIGN KEY"
  },
  {
    pattern: /\bALTER\s+TABLE.*\bDROP\s+CONSTRAINT\b/is,
    risk: "删除约束可能导致数据完整性问题",
    level: "medium",
    description: "DROP CONSTRAINT"
  }
];

/**
 * 分析 diff chunks 中的 migration 风险
 * @param diffChunks - PR 的 diff chunks 列表（来自 EvidencePack.files.diff_chunks）
 * @returns 检测到的 migration 风险列表
 */
export function analyzeMigrationRisks(
  diffChunks: Array<{ file_path?: string; patch?: string }>,
  changedFiles?: Array<{ path?: string; status?: string }>
): MigrationRisk[] {
  const risks: MigrationRisk[] = [];

  // 1. 从 diff_chunks 中筛选 migration 文件
  const migrationChunks = diffChunks.filter((chunk) =>
    isMigrationFile(chunk.file_path ?? "")
  );

  // 2. 也检查 changed_files 列表（有些文件可能没有 patch）
  const migrationFiles = changedFiles?.filter((f) =>
    isMigrationFile(f.path ?? "")
  ) ?? [];

  // 合并所有涉及的 migration 文件路径
  const allMigrationPaths = new Set([
    ...migrationChunks.map((c) => c.file_path ?? ""),
    ...migrationFiles.map((f) => f.path ?? "")
  ]);
  allMigrationPaths.delete("");

  // 3. 对每个 migration 文件分析风险
  for (const filePath of allMigrationPaths) {
    const chunk = migrationChunks.find((c) => c.file_path === filePath);
    const patchText = chunk?.patch ?? "";

    const statements = detectStatements(patchText);
    const fileRisk = assessFileRisk(statements, filePath);

    risks.push({
      file_path: filePath,
      risk_level: fileRisk.overallLevel,
      risks: fileRisk.descriptions,
      has_rollback: detectRollbackCapability(patchText),
      estimated_impact: fileRisk.impact,
      statements
    });
  }

  return risks;
}

/**
 * 判断文件是否为 migration 文件
 */
function isMigrationFile(path: string): boolean {
  if (!path) return false;
  return MIGRATION_PATTERNS.some((pattern) => pattern.test(path));
}

/**
 * 从 patch 文本中检测 SQL 语句及其风险
 */
function detectStatements(patchText: string): MigrationStatement[] {
  if (!patchText) return [];

  const statements: MigrationStatement[] = [];
  const lines = patchText.split("\n");

  // 只看新增行（以 + 开头，但不是 +++）
  const addedLines = lines
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");

  for (const { pattern, risk, level, description } of DANGEROUS_PATTERNS) {
    if (pattern.test(addedLines)) {
      statements.push({
        type: description,
        risk,
        table: extractTableName(addedLines, description),
        column: extractColumnName(addedLines, description)
      });
    }
  }

  return statements;
}

/**
 * 评估单个 migration 文件的总体风险
 */
function assessFileRisk(
  statements: MigrationStatement[],
  filePath: string
): {
  overallLevel: MigrationRisk["risk_level"];
  descriptions: string[];
  impact: string;
} {
  if (statements.length === 0) {
    // 文件在 migration 目录但没有检测到危险语句
    return {
      overallLevel: "low",
      descriptions: ["文件位于 migration 目录，但未检测到高风险 SQL 操作"],
      impact: "低影响"
    };
  }

  const descriptions = statements.map(
    (s) => `${s.type}: ${s.risk}`
  );

  const priority: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  let maxLevel: MigrationRisk["risk_level"] = "low";
  for (const stmt of statements) {
    const level = priority[stmt.risk.split(":")[0]?.trim().toLowerCase() ?? ""] ?? 2;
    if (level > (priority[maxLevel] ?? 0)) {
      // 用语句数量中最高风险等级
    }
  }

  // 根据包含的最高级别语句确定等级
  const hasCritical = statements.some((s) =>
    s.type.includes("DROP") || s.type.includes("TRUNCATE")
  );
  const hasHigh = statements.some((s) =>
    s.type.includes("NOT NULL") || s.type.includes("CHANGE TYPE")
  );

  let overallLevel: MigrationRisk["risk_level"] = "low";
  if (hasCritical) overallLevel = "critical";
  else if (hasHigh) overallLevel = "high";
  else if (statements.some((s) => s.risk.includes("medium"))) overallLevel = "medium";

  const impact = {
    critical: "高影响：可能导致数据丢失，需要停机维护和备份恢复方案",
    high: "较高影响：可能导致锁表或写入失败，需要灰度发布",
    medium: "中等影响：可能影响性能，建议在低峰期执行",
    low: "低影响：安全操作，可正常执行"
  }[overallLevel];

  return { overallLevel, descriptions, impact };
}

/**
 * 检测 patch 中是否包含回滚语句
 */
function detectRollbackCapability(patchText: string): boolean {
  if (!patchText) return false;
  const rollbackPatterns = [
    /\bDOWN\b/i,
    /\bROLLBACK\b/i,
    /\brevert/i,
    /\bundo/i,
    /\bdown\.sql/i,
    /\bDROP\s+.*IF\s+EXISTS\b/i
  ];
  return rollbackPatterns.some((p) => p.test(patchText));
}

/**
 * 从 SQL 文本中提取表名（简化版）
 */
function extractTableName(sql: string, statementType: string): string | undefined {
  const tablePattern = /\b(?:TABLE|INDEX|FROM|INTO|UPDATE|JOIN)\s+[`"']?(\w+)[`"']?/i;
  const match = sql.match(tablePattern);
  return match?.[1];
}

/**
 * 从 SQL 文本中提取列名（简化版）
 */
function extractColumnName(sql: string, statementType: string): string | undefined {
  const colPattern = /\b(?:COLUMN|ADD|DROP|MODIFY|ALTER)\s+[`"']?(\w+)[`"']?/i;
  const match = sql.match(colPattern);
  return match?.[1];
}
