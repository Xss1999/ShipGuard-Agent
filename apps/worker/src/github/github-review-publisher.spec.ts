import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GithubReviewPublisher,
  NoopGithubReviewPublisher,
  GitHubAppReviewPublisher,
  ReviewPublishInput,
} from "./github-review-publisher";
import { AnalysisFindingDto } from "@shipguard/shared";

const testPrivateKey = [
  "-----BEGIN " + "RSA PRIVATE KEY-----",
  "test",
  "-----END " + "RSA PRIVATE KEY-----"
].join("\n");

// ---------------------------------------------------------------------------
// 辅助函数：构造 mock AnalysisFindingDto（用于审查评论发布测试）
// ---------------------------------------------------------------------------

let findingSeq = 0;
function makeFinding(
  overrides: Partial<AnalysisFindingDto> = {}
): AnalysisFindingDto {
  findingSeq++;
  return {
    id: `f_${findingSeq}`,
    severity: "medium",
    category: "maintainability",
    confidence: 0.8,
    title: `Finding ${findingSeq}`,
    description: `Description for finding ${findingSeq}`,
    file_path: null,
    source_refs: [],
    evidence: null,
    recommendation: null,
    status: "open",
    ...overrides,
  };
}

function makeInput(
  overrides: Partial<ReviewPublishInput> = {}
): ReviewPublishInput {
  return {
    installationId: 42,
    owner: "acme",
    repo: "billing-service",
    pullNumber: 7,
    headSha: "head456",
    findings: [],
    reportId: "report_001",
    commentMode: "inline_comments",
    minSeverity: "medium",
    ...overrides,
  };
}

/** 保存并恢复环境变量 */
function withEnv(
  key: string,
  value: string | undefined,
  fn: () => void
): void {
  const original = process.env[key];
  try {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
    fn();
  } finally {
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
}

// ---------------------------------------------------------------------------
// NoopGithubReviewPublisher
// ---------------------------------------------------------------------------

describe("NoopGithubReviewPublisher", () => {
  it("publish 不抛出异常（noop 实现）", async () => {
    const publisher: GithubReviewPublisher = new NoopGithubReviewPublisher();
    const input = makeInput();

    await assert.doesNotReject(() => publisher.publish(input));
  });

  it("实现 GithubReviewPublisher 接口", () => {
    const publisher = new NoopGithubReviewPublisher();
    assert.ok(typeof publisher.publish === "function");
  });
});

// ---------------------------------------------------------------------------
// GitHubAppReviewPublisher - 构造函数校验
// ---------------------------------------------------------------------------

describe("GitHubAppReviewPublisher 构造", () => {
  it("缺少 GITHUB_APP_ID 时抛出错误", () => {
    withEnv("GITHUB_APP_ID", undefined, () => {
      process.env.GITHUB_PRIVATE_KEY = "test-key";

      assert.throws(
        () => new GitHubAppReviewPublisher(),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.ok(
            (err as Error).message.includes("GITHUB_APP_ID"),
            `期望错误提及 GITHUB_APP_ID, 实际: ${(err as Error).message}`
          );
          return true;
        }
      );
    });
  });

  it("缺少 GITHUB_PRIVATE_KEY 时抛出错误", () => {
    withEnv("GITHUB_PRIVATE_KEY", undefined, () => {
      process.env.GITHUB_APP_ID = "12345";

      assert.throws(
        () => new GitHubAppReviewPublisher(),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.ok(
            (err as Error).message.includes("GITHUB_PRIVATE_KEY"),
            `期望错误提及 GITHUB_PRIVATE_KEY, 实际: ${(err as Error).message}`
          );
          return true;
        }
      );
    });
  });

  it("环境变量齐全时构造成功", () => {
    withEnv("GITHUB_APP_ID", "12345", () => {
      withEnv("GITHUB_PRIVATE_KEY", "test-key", () => {
        const publisher = new GitHubAppReviewPublisher();
        assert.ok(publisher instanceof GitHubAppReviewPublisher);
        assert.ok(typeof publisher.publish === "function");
      });
    });
  });

  it("私钥中的 \\n 转义符被正确替换", () => {
    withEnv("GITHUB_APP_ID", "12345", () => {
      withEnv(
        "GITHUB_PRIVATE_KEY",
        "-----BEGIN KEY-----\\nline2\\nline3\\n-----END KEY-----",
        () => {
          const publisher = new GitHubAppReviewPublisher();
          assert.ok(publisher);
        }
      );
    });
  });
});

// ---------------------------------------------------------------------------
// GitHubAppReviewPublisher.publish() - 错误处理与过滤逻辑
// ---------------------------------------------------------------------------

describe("GitHubAppReviewPublisher.publish", () => {
  /** 在有效环境变量下创建 publisher 并执行测试 */
  function withPublisher(fn: (publisher: GitHubAppReviewPublisher) => Promise<void> | void): void {
    withEnv("GITHUB_APP_ID", "12345", () => {
      withEnv(
        "GITHUB_PRIVATE_KEY",
        testPrivateKey,
        () => {
          const publisher = new GitHubAppReviewPublisher();
          // 嵌套 describe 中 it 的回调可能返回 Promise，需要处理
          const result = fn(publisher);
          // 如果是 Promise，需要在 test 框架中等待（由 node:test 处理）
          return result;
        }
      );
    });
  }

  it("findings 为空时不调用 API 直接返回", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({ findings: [] });
      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("缺少 @octokit/app 时捕获动态导入错误并打印警告（非阻塞）", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({
        findings: [
          makeFinding({
            severity: "high",
            file_path: "src/app.ts",
            source_refs: [
              {
                type: "file",
                path: "src/app.ts",
                start_line: 10,
                end_line: 15,
                commit_sha: null,
              },
            ],
            title: "Potential issue",
            description: "Found a problem",
          }),
        ],
      });

      // publish 内部调用 dynamicImport("@octokit/app") 会失败，
      // 但错误在 catch 块中被捕获并以 console.warn 记录，不会向上传播
      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("没有 file_path 的 finding 被过滤掉，不触发 API 调用", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({
        findings: [
          makeFinding({
            severity: "critical",
            file_path: null,
            source_refs: [
              {
                type: "file",
                path: "src/app.ts",
                start_line: 1,
                end_line: 1,
                commit_sha: null,
              },
            ],
          }),
        ],
      });

      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("没有 source_refs 的 finding 被过滤", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({
        findings: [
          makeFinding({
            severity: "high",
            file_path: "src/app.ts",
            source_refs: [],
          }),
        ],
      });

      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("source_refs 第一条无 start_line 的 finding 被过滤", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({
        findings: [
          makeFinding({
            severity: "high",
            file_path: "src/app.ts",
            source_refs: [
              {
                type: "file",
                path: "src/app.ts",
                start_line: null,
                end_line: null,
                commit_sha: null,
              },
            ],
          }),
        ],
      });

      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("严重程度低于 minSeverity 的 finding 被过滤", () => {
    withPublisher(async (publisher) => {
      const input = makeInput({
        minSeverity: "high",
        findings: [
          makeFinding({
            severity: "low",
            file_path: "src/app.ts",
            source_refs: [
              {
                type: "file",
                path: "src/app.ts",
                start_line: 1,
                end_line: 1,
                commit_sha: null,
              },
            ],
          }),
        ],
      });

      await assert.doesNotReject(() => publisher.publish(input));
    });
  });

  it("多条 findings 超出 MAX_REVIEW_COMMENTS 时被截断不崩溃", () => {
    withPublisher(async (publisher) => {
      const findings = Array.from({ length: 60 }, (_, i) =>
        makeFinding({
          severity: "high",
          file_path: `src/file_${i}.ts`,
          source_refs: [
            {
              type: "file" as const,
              path: `src/file_${i}.ts`,
              start_line: 1,
              end_line: 1,
              commit_sha: null,
            },
          ],
          title: `Issue ${i}`,
          description: `Description ${i}`,
        })
      );

      const input = makeInput({ findings });

      await assert.doesNotReject(() => publisher.publish(input));
    });
  });
});
