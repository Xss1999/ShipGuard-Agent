/** 大 PR 分块分析的阈值常量 */

/** 单个分块的最大字节数（约 200KB） */
export const DIFF_TOO_LARGE_BYTES = 200_000;

/** 触发分块的文件数阈值 */
export const FILES_TOO_MANY = 100;

// ============================================================================
// 优先级分类
// ============================================================================

/** 高风险优先级匹配模式 — 按路径匹配，命中的文件优先进入前几个分块 */
const HIGH_PRIORITY_PATTERNS: RegExp[] = [
  /migration/i,
  /migrate/i,
  /migraciones/i,
  /security/i,
  /secur/i,
  /crypto/i,
  /auth/i,
  /login/i,
  /permissions?/i,
  /oauth/i,
  /token/i,
  /payment/i,
  /billing/i,
  /checkout/i,
  /invoice/i,
  /\.spec\./i,
  /\.test\./i,
  /__tests__/i,
  /test\//i,
  /\.e2e\./i,
  /integration/i,
];

/** 根据文件路径判断优先级 */
export function classifyFilePriority(filePath: string): "high" | "normal" {
  for (const pattern of HIGH_PRIORITY_PATTERNS) {
    if (pattern.test(filePath)) {
      return "high";
    }
  }
  return "normal";
}

// ============================================================================
// 分块输出类型
// ============================================================================

/** 单个 diff 分块的元数据 */
export interface DiffChunk {
  /** 分块序号（从 0 开始） */
  chunkIndex: number;
  /** 总分块数 */
  totalChunks: number;
  /** 该分块包含的 diff 文件 */
  files: Record<string, unknown>[];
  /** 该分块的总字节数 */
  totalBytes: number;
  /** 该分块包含的文件路径列表 */
  filePaths: string[];
}

// ============================================================================
// 辅助函数
// ============================================================================

/** 估算单个 diff 文件的字节数（基于 patch 文本） */
function estimateFileBytes(file: Record<string, unknown>): number {
  const patch =
    typeof file.patch === "string"
      ? file.patch
      : typeof (file as any).patch_text === "string"
        ? (file as any).patch_text
        : null;
  if (patch) {
    return Buffer.byteLength(patch, "utf-8");
  }
  return 0;
}

/** 按文件大小降序排序 */
function sortBySizeDesc(
  files: Record<string, unknown>[]
): Record<string, unknown>[] {
  return [...files].sort((a, b) => estimateFileBytes(b) - estimateFileBytes(a));
}

/** 创建分块对象 */
function createChunk(
  files: Record<string, unknown>[],
  index: number
): DiffChunk {
  return {
    chunkIndex: index,
    totalChunks: 1,
    files,
    totalBytes: files.reduce((sum, f) => sum + estimateFileBytes(f), 0),
    filePaths: files.map((f) =>
      String(
        f.file_path ??
          f.path ??
          (f as any).filename ??
          ""
      )
    ),
  };
}

// ============================================================================
// 分块核心逻辑
// ============================================================================

/**
 * 将 diff 文件数组按优先级和字节限制拆分为多个分块。
 *
 * 策略：
 * 1. 高风险文件（migration/security/auth/payment/test）优先排在前面
 * 2. 每个分块不超过 maxBytesPerChunk
 * 3. 单个超大文件独占一个分块
 */
export function chunkDiffFiles(
  files: Record<string, unknown>[],
  maxBytesPerChunk: number = DIFF_TOO_LARGE_BYTES
): DiffChunk[] {
  if (files.length === 0) {
    return [];
  }

  // 仅一个分块即可容纳所有文件时，返回单个分块
  const totalBytes = files.reduce((sum, f) => sum + estimateFileBytes(f), 0);
  if (totalBytes <= maxBytesPerChunk && files.length <= 1) {
    return [createChunk(files, 0)];
  }

  // 分离高优先级和普通优先级文件
  const highPriority: Record<string, unknown>[] = [];
  const normalPriority: Record<string, unknown>[] = [];

  for (const file of files) {
    const path = String(
      file.file_path ??
        file.path ??
        (file as any).filename ??
        ""
    );
    if (classifyFilePriority(path) === "high") {
      highPriority.push(file);
    } else {
      normalPriority.push(file);
    }
  }

  // 各自按文件大小降序排列，高优先级在前
  const prioritized = [
    ...sortBySizeDesc(highPriority),
    ...sortBySizeDesc(normalPriority),
  ];

  // 贪心分块
  const chunks: DiffChunk[] = [];
  let currentChunk: Record<string, unknown>[] = [];
  let currentBytes = 0;

  for (const file of prioritized) {
    const fileBytes = estimateFileBytes(file);

    // 超大文件（自身超过阈值）：先结束当前分块，再独占一个新分块
    if (fileBytes > maxBytesPerChunk) {
      if (currentChunk.length > 0) {
        chunks.push(createChunk(currentChunk, chunks.length));
        currentChunk = [];
        currentBytes = 0;
      }
      chunks.push(createChunk([file], chunks.length));
      continue;
    }

    // 加入当前文件会超出字节限制 → 结束当前分块
    if (currentBytes + fileBytes > maxBytesPerChunk && currentChunk.length > 0) {
      chunks.push(createChunk(currentChunk, chunks.length));
      currentChunk = [];
      currentBytes = 0;
    }

    currentChunk.push(file);
    currentBytes += fileBytes;
  }

  // 收尾最后一个分块
  if (currentChunk.length > 0) {
    chunks.push(createChunk(currentChunk, chunks.length));
  }

  // 回填 totalChunks
  const total = chunks.length;
  for (const chunk of chunks) {
    chunk.totalChunks = total;
  }

  return chunks;
}

// ============================================================================
// 阈值判断
// ============================================================================

/**
 * 判断是否需要对 diff 进行分块分析。
 * 条件：文件数 > FILES_TOO_MANY 或 总字节数 > DIFF_TOO_LARGE_BYTES
 */
export function shouldUseChunking(
  changedFiles: Record<string, unknown>[],
  diffChunks: Record<string, unknown>[]
): boolean {
  const totalFiles = changedFiles.length;
  const totalBytes = diffChunks.reduce((sum, chunk) => {
    const patch =
      typeof chunk.patch === "string"
        ? chunk.patch
        : typeof (chunk as any).patch_text === "string"
          ? (chunk as any).patch_text
          : "";
    return sum + Buffer.byteLength(patch, "utf-8");
  }, 0);

  return totalFiles > FILES_TOO_MANY || totalBytes > DIFF_TOO_LARGE_BYTES;
}
