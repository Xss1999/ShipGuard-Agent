import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeIncrementalDiff,
  mergeIncrementalFindings,
  IncrementalDiffResult,
} from "./incremental-merge";
import { AnalysisFindingDto } from "@shipguard/shared";

// ---------------------------------------------------------------------------
// 辅助函数：构造 mock AnalysisFindingDto
// ---------------------------------------------------------------------------

let findingSeq = 0;
function makeFinding(
  overrides: Partial<AnalysisFindingDto> = {}
): AnalysisFindingDto {
  findingSeq++;
  return {
    id: `finding_${findingSeq}`,
    severity: "medium",
    category: "maintainability",
    confidence: 0.8,
    title: `Finding ${findingSeq}`,
    description: `Description ${findingSeq}`,
    file_path: null,
    source_refs: [],
    evidence: null,
    recommendation: null,
    status: "open",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// computeIncrementalDiff
// ---------------------------------------------------------------------------

describe("computeIncrementalDiff", () => {
  it("所有文件都被修改：无复用 findings", () => {
    const currentFiles = ["src/a.ts", "src/b.ts"];
    const compareFiles = [
      { filename: "src/a.ts", status: "modified" },
      { filename: "src/b.ts", status: "modified" },
    ];
    const previous = [
      makeFinding({ file_path: "src/a.ts" }),
      makeFinding({ file_path: "src/b.ts" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    assert.deepStrictEqual(result.changedFiles, ["src/a.ts", "src/b.ts"]);
    assert.deepStrictEqual(result.unchangedFiles, []);
    assert.deepStrictEqual(result.reusedFindings, []);
    assert.strictEqual(result.supersededFindings.length, 2);
  });

  it("部分文件未修改：复用未变更文件的 findings", () => {
    const currentFiles = ["src/a.ts", "src/b.ts", "src/c.ts"];
    const compareFiles = [
      { filename: "src/a.ts", status: "modified" },
      // b.ts 和 c.ts 不在 compareFiles 中 → 视为未变更
    ];
    const previous = [
      makeFinding({ file_path: "src/a.ts", title: "fix me" }),
      makeFinding({ file_path: "src/b.ts", title: "keep me" }),
      makeFinding({ file_path: "src/c.ts", title: "also keep" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    assert.deepStrictEqual(result.changedFiles, ["src/a.ts"]);
    assert.deepStrictEqual(result.unchangedFiles, ["src/b.ts", "src/c.ts"]);
    assert.strictEqual(result.reusedFindings.length, 2);
    assert.ok(result.reusedFindings.some((f) => f.title === "keep me"));
    assert.ok(result.reusedFindings.some((f) => f.title === "also keep"));
    assert.strictEqual(result.supersededFindings.length, 1);
    assert.strictEqual(result.supersededFindings[0]?.title, "fix me");
  });

  it("removed 状态的文件不视为 modified", () => {
    const currentFiles = ["src/a.ts"];
    const compareFiles = [
      { filename: "src/a.ts", status: "removed" },
    ];
    const previous = [
      makeFinding({ file_path: "src/a.ts" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    // removed 文件被过滤 → a.ts 从 currentFiles 中去掉 modifiedInPush 后成为 unchanged
    assert.deepStrictEqual(result.changedFiles, []);
    assert.deepStrictEqual(result.unchangedFiles, ["src/a.ts"]);
    assert.strictEqual(result.reusedFindings.length, 1);
    assert.strictEqual(result.supersededFindings.length, 0);
  });

  it("file_path 为 null 的 finding 被取代（不会进入复用）", () => {
    const currentFiles = ["src/a.ts"];
    const compareFiles = [
      { filename: "src/a.ts", status: "modified" },
    ];
    const previous = [
      makeFinding({ file_path: null, title: "no path finding" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    // file_path 为 null → !finding.file_path 为 false，但 unchangedFiles.includes(null) 为 false
    // 所以被放入 supersededFindings
    assert.strictEqual(result.reusedFindings.length, 0);
    assert.strictEqual(result.supersededFindings.length, 1);
  });

  it("空的 currentFiles 返回空的变更集合", () => {
    const currentFiles: string[] = [];
    const compareFiles = [
      { filename: "src/a.ts", status: "modified" },
    ];
    const previous: AnalysisFindingDto[] = [];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    assert.deepStrictEqual(result.changedFiles, []);
    assert.deepStrictEqual(result.unchangedFiles, []);
    assert.deepStrictEqual(result.reusedFindings, []);
    assert.deepStrictEqual(result.supersededFindings, []);
  });

  it("空的 compareFiles：所有 currentFiles 视为未变更", () => {
    const currentFiles = ["src/a.ts", "src/b.ts"];
    const compareFiles: Array<{ filename: string; status: string }> = [];
    const previous = [
      makeFinding({ file_path: "src/a.ts" }),
      makeFinding({ file_path: "src/b.ts" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    assert.deepStrictEqual(result.changedFiles, []);
    assert.deepStrictEqual(result.unchangedFiles, ["src/a.ts", "src/b.ts"]);
    assert.strictEqual(result.reusedFindings.length, 2);
    assert.strictEqual(result.supersededFindings.length, 0);
  });

  it("复用 findings 是浅拷贝（不修改原对象）", () => {
    const currentFiles = ["src/a.ts"];
    const compareFiles: Array<{ filename: string; status: string }> = [];
    const previous = [
      makeFinding({ file_path: "src/a.ts", title: "original" }),
    ];

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    assert.strictEqual(result.reusedFindings.length, 1);
    // 复用的 finding 应不等于原对象（浅拷贝）
    assert.notStrictEqual(result.reusedFindings[0], previous[0]);
    // 但内容应一致
    assert.strictEqual(result.reusedFindings[0]?.title, "original");
  });

  it("大量文件场景：正确处理数百个文件", () => {
    const currentFiles: string[] = [];
    const compareFiles: Array<{ filename: string; status: string }> = [];
    const previous: AnalysisFindingDto[] = [];

    for (let i = 0; i < 200; i++) {
      const path = `src/file_${i}.ts`;
      currentFiles.push(path);
      if (i % 2 === 0) {
        compareFiles.push({ filename: path, status: "modified" });
      }
      previous.push(makeFinding({ file_path: path }));
    }

    const result = computeIncrementalDiff(currentFiles, previous, compareFiles);

    // 一半的文件被修改
    assert.strictEqual(result.changedFiles.length, 100);
    assert.strictEqual(result.unchangedFiles.length, 100);
    // 每个文件一个 finding：100 个复用，100 个被取代
    assert.strictEqual(result.reusedFindings.length, 100);
    assert.strictEqual(result.supersededFindings.length, 100);
  });
});

// ---------------------------------------------------------------------------
// mergeIncrementalFindings
// ---------------------------------------------------------------------------

describe("mergeIncrementalFindings", () => {
  it("新 findings 覆盖同文件的复用 findings", () => {
    const reused = [
      makeFinding({ file_path: "src/a.ts", title: "old a" }),
      makeFinding({ file_path: "src/b.ts", title: "keep b" }),
    ];
    const newFindings = [
      makeFinding({ file_path: "src/a.ts", title: "new a" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.strictEqual(result.length, 2);
    // src/b.ts 的复用 finding 被保留
    assert.ok(result.some((f) => f.title === "keep b"));
    // src/a.ts 的新 finding 替换了旧的
    assert.ok(result.some((f) => f.title === "new a"));
    assert.strictEqual(result.filter((f) => f.file_path === "src/a.ts").length, 1);
  });

  it("新 findings 补充不同文件的复用 findings", () => {
    const reused = [
      makeFinding({ file_path: "src/a.ts", title: "keep a" }),
    ];
    const newFindings = [
      makeFinding({ file_path: "src/b.ts", title: "new b" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.strictEqual(result.length, 2);
    assert.ok(result.some((f) => f.title === "keep a"));
    assert.ok(result.some((f) => f.title === "new b"));
  });

  it("file_path 为 null 的复用 findings 始终保留", () => {
    const reused = [
      makeFinding({ file_path: null, title: "null-path finding" }),
    ];
    const newFindings = [
      makeFinding({ file_path: "src/a.ts", title: "new finding" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.strictEqual(result.length, 2);
    assert.ok(result.some((f) => f.title === "null-path finding"));
  });

  it("空的复用 findings：仅返回新 findings", () => {
    const reused: AnalysisFindingDto[] = [];
    const newFindings = [
      makeFinding({ file_path: "src/a.ts" }),
      makeFinding({ file_path: "src/b.ts" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.deepStrictEqual(result, newFindings);
  });

  it("空的新 findings：仅返回复用 findings", () => {
    const reused = [
      makeFinding({ file_path: "src/a.ts" }),
    ];
    const newFindings: AnalysisFindingDto[] = [];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.deepStrictEqual(result, reused);
  });

  it("两者都为空：返回空数组", () => {
    const result = mergeIncrementalFindings([], []);
    assert.deepStrictEqual(result, []);
  });

  it("新 findings file_path 为 null 时不影响复用 findings", () => {
    const reused = [
      makeFinding({ file_path: "src/a.ts", title: "keep a" }),
    ];
    const newFindings = [
      makeFinding({ file_path: null, title: "no-path new" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.strictEqual(result.length, 2);
    assert.ok(result.some((f) => f.title === "keep a"));
    assert.ok(result.some((f) => f.title === "no-path new"));
  });

  it("返回顺序：保留的复用在前，新 findings 在后", () => {
    const reused = [
      makeFinding({ file_path: "src/x.ts", title: "reused" }),
    ];
    const newFindings = [
      makeFinding({ file_path: "src/y.ts", title: "new" }),
    ];

    const result = mergeIncrementalFindings(reused, newFindings);

    assert.strictEqual(result[0]?.title, "reused");
    assert.strictEqual(result[1]?.title, "new");
  });
});
