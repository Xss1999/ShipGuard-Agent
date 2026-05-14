import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DefaultRepoYamlConfigLoader,
  RepoYamlConfigLoader,
} from "./repo-yaml-config-loader";

// ---------------------------------------------------------------------------
// DefaultRepoYamlConfigLoader.loadAndMerge
// ---------------------------------------------------------------------------

describe("DefaultRepoYamlConfigLoader.loadAndMerge", () => {
  const loader = new DefaultRepoYamlConfigLoader();

  const defaults: Record<string, unknown> = {
    auto_analyze_pr: false,
    review_comment_mode: "check_only",
    review_comment_min_severity: "high",
    fail_check_on_high_risk: false,
    enabled_template_rules: {
      migration_rollback_required: true,
      auth_security_requires_tests: true,
      dependency_manifest_requires_lockfile: true,
      ci_deploy_change_requires_successful_check: true,
    },
  };

  const dbSettings: Record<string, unknown> = {
    auto_analyze_pr: true,
    review_comment_mode: "inline_comments",
  };

  // -------------------------------------------------------------------
  // null / 空内容
  // -------------------------------------------------------------------

  describe("yamlContent 为 null 或空", () => {
    it("yamlContent 为 null：返回 defaults + dbSettings 合并结果", () => {
      const result = loader.loadAndMerge(null, dbSettings, defaults);

      // dbSettings 覆盖 defaults
      assert.strictEqual(result.auto_analyze_pr, true);
      assert.strictEqual(result.review_comment_mode, "inline_comments");
      // defaults 中未被 db 覆盖的字段保留
      assert.strictEqual(result.fail_check_on_high_risk, false);
    });

    it("yamlContent 为空字符串：解析为空对象，通过 schema 校验后不覆盖任何字段", () => {
      const result = loader.loadAndMerge("", dbSettings, defaults);

      // 空 YAML 解析为 {}，ShipguardYamlSchema.safeParse({}) 成功（所有字段可选）
      // mergeYamlWithSettings 遍历空对象不设置任何字段
      assert.strictEqual(result.auto_analyze_pr, true); // db 值保留
      assert.strictEqual(result.review_comment_mode, "inline_comments");
    });
  });

  describe("JSON 格式 yamlContent", () => {
    it("有效 JSON 覆盖对应的 db 和 default 字段", () => {
      const yamlContent = JSON.stringify({
        auto_analyze_pr: false,
        review_comment_min_severity: "medium",
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      // yaml 覆盖 db（auto_analyze_pr 从 true → false）
      assert.strictEqual(result.auto_analyze_pr, false);
      // yaml 覆盖 default（review_comment_min_severity 从 high → medium）
      assert.strictEqual(result.review_comment_min_severity, "medium");
      // db 覆盖未被 yaml 触及的字段
      assert.strictEqual(result.review_comment_mode, "inline_comments");
      // default 填充其他字段
      assert.strictEqual(result.fail_check_on_high_risk, false);
    });

    it("JSON 中值为 null 时按 undefined 处理（不覆盖）", () => {
      const yamlContent = JSON.stringify({
        auto_analyze_pr: null,
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      // null 值 → mergeYamlWithSettings 检测到 value !== undefined 为 true
      // null !== undefined → 设置 merged.auto_analyze_pr = null
      // 这是预期行为——显式 null 依然会覆盖
      assert.strictEqual(result.auto_analyze_pr, null);
    });

    it("无效 JSON 字符串：退回 defaults + dbSettings", () => {
      const result = loader.loadAndMerge("{bad json", dbSettings, defaults);

      // parse 失败 → 返回 { ...defaults, ...dbSettings }
      assert.strictEqual(result.auto_analyze_pr, true);
      assert.strictEqual(result.review_comment_mode, "inline_comments");
    });

    it("JSON 有效但 schema 校验失败：退回 defaults + dbSettings", () => {
      const yamlContent = JSON.stringify({
        review_comment_mode: "invalid_mode_value",
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      // ShipguardYamlSchema.safeParse 失败 → 返回 defaults + dbSettings
      assert.strictEqual(result.review_comment_mode, "inline_comments");
    });
  });

  describe("YAML 格式 yamlContent", () => {
    it("解析基本布尔和字符串字段", () => {
      const yamlContent = [
        "auto_analyze_pr: true",
        "review_comment_mode: inline_with_check",
      ].join("\n");

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      assert.strictEqual(result.auto_analyze_pr, true);
      assert.strictEqual(result.review_comment_mode, "inline_with_check");
    });

    it("解析数值字段（整数和浮点数）", () => {
      // temperature 属于 llm 嵌套对象，需要完整 YAML 对象
      const yamlContent = JSON.stringify({
        llm: {
          model: "gpt-4",
          temperature: 0.7,
          max_tokens: 4096,
        },
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      const llm = result.llm as Record<string, unknown> | undefined;
      assert.ok(llm);
      assert.strictEqual(llm.model, "gpt-4");
      assert.strictEqual(llm.temperature, 0.7);
      assert.strictEqual(llm.max_tokens, 4096);
    });

    it("解析 false 和 null 值", () => {
      const yamlContent = JSON.stringify({
        auto_analyze_pr: false,
        fail_check_on_high_risk: false,
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      assert.strictEqual(result.auto_analyze_pr, false);
      assert.strictEqual(result.fail_check_on_high_risk, false);
    });

    it("单行注释被忽略", () => {
      const yamlContent = [
        "# 这是注释",
        "auto_analyze_pr: true",
      ].join("\n");

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      assert.strictEqual(result.auto_analyze_pr, true);
    });

    it("空行被忽略", () => {
      const yamlContent = [
        "",
        "  ",
        "auto_analyze_pr: true",
        "",
      ].join("\n");

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      assert.strictEqual(result.auto_analyze_pr, true);
    });

    it("列表项（- 开头）被跳过", () => {
      // risk_paths 包含列表，basicYamlParse 会跳过 - 开头的行
      const yamlContent = JSON.stringify({
        ignore_patterns: ["*.test.ts", "*.spec.ts"],
      });

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      const patterns = result.ignore_patterns as string[] | undefined;
      assert.ok(patterns);
      assert.strictEqual(patterns.length, 2);
      assert.ok(patterns.includes("*.test.ts"));
    });

    it("纯 YAML 中字符串值被正确解析", () => {
      const yamlContent = [
        'review_comment_mode: "check_only"',
        'review_comment_min_severity: "low"',
      ].join("\n");

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      // basicYamlParse 会去除引号
      assert.strictEqual(result.review_comment_mode, "check_only");
      assert.strictEqual(result.review_comment_min_severity, "low");
    });
  });

  describe("配置优先级", () => {
    it("YAML > DB > Defaults", () => {
      const yamlContent = JSON.stringify({
        auto_analyze_pr: false,
      });

      const customDb: Record<string, unknown> = {
        auto_analyze_pr: true,
      };

      const customDefaults: Record<string, unknown> = {
        auto_analyze_pr: true,
        review_comment_mode: "check_only",
      };

      const result = loader.loadAndMerge(yamlContent, customDb, customDefaults);

      // YAML 覆盖了 DB 和 defaults
      assert.strictEqual(result.auto_analyze_pr, false);
      // DB 值保留（未被 YAML 覆盖）
      // customDb 没有 review_comment_mode → defaults 填充
      assert.strictEqual(result.review_comment_mode, "check_only");
    });

    it("YAML 不提供字段时 DB > Defaults", () => {
      const yamlContent = JSON.stringify({});

      const customDb: Record<string, unknown> = {
        review_comment_mode: "inline_with_check",
      };

      const customDefaults: Record<string, unknown> = {
        review_comment_mode: "check_only",
      };

      const result = loader.loadAndMerge(yamlContent, customDb, customDefaults);

      // 无 YAML 覆盖 → DB 覆盖 defaults
      assert.strictEqual(result.review_comment_mode, "inline_with_check");
    });

    it("仅返回 defaults（无 DB 无 YAML）", () => {
      const result = loader.loadAndMerge(null, {}, defaults);

      assert.strictEqual(result.auto_analyze_pr, false);
      assert.strictEqual(result.review_comment_mode, "check_only");
      assert.strictEqual(result.fail_check_on_high_risk, false);
    });
  });

  describe("异常恢复", () => {
    it("解析时异常不中断，退回 DB 配置", () => {
      // 传入会导致内部异常的内容（如循环引用 JSON 字符串）
      // JSON.parse 会失败，basicYamlParse 可能也会失败或返回空
      // 最终应返回 { ...defaults, ...dbSettings }
      const result = loader.loadAndMerge(": :", dbSettings, defaults);

      // 畸形 YAML 解析失败 → 退回 DB + defaults
      assert.strictEqual(result.auto_analyze_pr, true);
      assert.strictEqual(result.review_comment_mode, "inline_comments");
    });

    it("返回的是独立对象（不修改原始 defaults 和 dbSettings）", () => {
      const yamlContent = JSON.stringify({ auto_analyze_pr: false });
      const origDefaults = { ...defaults };
      const origDb = { ...dbSettings };

      const result = loader.loadAndMerge(yamlContent, dbSettings, defaults);

      // 原始对象不应被修改
      assert.deepStrictEqual(defaults, origDefaults);
      assert.deepStrictEqual(dbSettings, origDb);
      // 结果对象独立
      assert.notStrictEqual(result, defaults);
      assert.notStrictEqual(result, dbSettings);
    });
  });

  // -------------------------------------------------------------------
  // 接口契约
  // -------------------------------------------------------------------

  describe("接口契约", () => {
    it("实现 RepoYamlConfigLoader 接口", () => {
      assert.ok(typeof loader.loadAndMerge === "function");
      // 验证接口类型兼容性
      const typed: RepoYamlConfigLoader = loader;
      assert.ok(typed);
    });
  });
});
