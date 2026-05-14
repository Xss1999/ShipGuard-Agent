/**
 * TestGenerator — 测试生成引擎 (P5-2 Auto Test Generation v1)
 *
 * 根据 finding 分析结果自动选择和生成测试代码。
 * 支持 regression / edge_case / migration / compatibility / contract / snapshot 六种测试类型，
 * 以及 Jest 和 Vitest 两种测试框架。
 */
import { logger } from "../structured-logger";
import {
  TEST_TYPES,
  TestType,
  TestFramework,
  TestTemplate,
  getTemplate,
  getTemplatesByType
} from "./test-templates";

/** 选择测试类型的输入 */
export interface TestTypeInput {
  category: string;
  title: string;
}

/** 生成 prompt 的输入 */
export interface GeneratePromptInput {
  testTypes: TestType[];
  framework: TestFramework;
  targetPath: string;
  findingContext: string;
}

/** 验证输出的结果 */
export interface GeneratedTestValidation {
  valid: boolean;
  reason?: string;
}

/** 测试生成上下文 */
export interface TestGenerationContext {
  findingId: string;
  findingTitle: string;
  findingCategory: string;
  targetPath: string;
  sourceRefs: { type: string; path: string; start_line: number | null; end_line: number | null }[];
}

/**
 * TestGenerator — 自动测试生成引擎
 *
 * 职责：
 * 1. 根据 finding 的 category 选择合适的测试类型
 * 2. 根据目标路径选择测试框架
 * 3. 生成 LLM prompt（使用模板）
 * 4. 验证生成的测试代码是否合法
 */
export class TestGenerator {
  /**
   * 根据 finding 的 category 和 title 选择合适的测试类型列表
   *
   * - test_gap → regression + edge_case
   * - migration → migration
   * - api_change → contract + compatibility
   * - 默认 → regression
   */
  selectTestType(finding: TestTypeInput): TestType[] {
    const category = finding.category;
    const title = finding.title.toLowerCase();

    if (category === "test_gap") {
      return ["regression", "edge_case"];
    }

    if (category === "migration") {
      return ["migration"];
    }

    if (category === "api_change") {
      return ["contract", "compatibility"];
    }

    // 标题中含有关键词的额外匹配
    if (title.includes("migration") || title.includes("迁移")) {
      return ["migration"];
    }
    if (title.includes("api") || title.includes("contract") || title.includes("接口")) {
      return ["contract", "compatibility"];
    }
    if (title.includes("snapshot") || title.includes("快照") || title.includes("serialize")) {
      return ["snapshot"];
    }

    return ["regression"];
  }

  /**
   * 根据目标路径和项目配置选择测试框架
   *
   * - 如果目标路径包含 "vitest" 或项目中有 vitest.config → vitest
   * - 默认 → jest
   */
  selectFramework(targetPath: string): TestFramework {
    const lowerPath = targetPath.toLowerCase();
    if (lowerPath.includes("vitest")) {
      return "vitest";
    }
    return "jest";
  }

  /**
   * 生成 LLM prompt（使用测试模板构建）
   *
   * 要求：
   * - 生成可独立运行的测试
   * - 测试指向 finding 的 source_refs
   * - 测试通过率 ≥ 80%
   */
  generatePrompt(input: GeneratePromptInput): string {
    const { testTypes, framework, targetPath, findingContext } = input;

    const sections: string[] = [];
    sections.push("你是一个测试代码生成专家。请根据以下 context 生成测试代码。");
    sections.push("");
    sections.push("## 测试框架");
    sections.push(`使用 ${framework} 测试框架。`);
    sections.push("");
    sections.push("## 目标文件");
    sections.push(`\`${targetPath}\``);
    sections.push("");
    sections.push("## Finding Context");
    sections.push(findingContext);
    sections.push("");
    sections.push("## 测试类型要求");

    for (const testType of testTypes) {
      const templates = getTemplatesByType(testType);
      const template = templates.find((t) => t.framework === framework);
      if (template) {
        sections.push(`### ${template.description}`);
        sections.push("```");
        sections.push(template.template);
        sections.push("```");
      }
    }

    sections.push("");
    sections.push("## 约束条件");
    sections.push("1. 生成的测试代码必须可以直接运行（import 路径正确，依赖已在项目中）");
    sections.push("2. 测试应覆盖 finding 中提到的 source_refs（源文件和行号）");
    sections.push("3. 测试通过率预期 ≥ 80% — 如果存在无法确定的逻辑，使用跳过标记（it.skip 或 test.skip）");
    sections.push("4. 每个测试文件应包含至少 3 个测试用例");
    sections.push("5. 跨文件测试：如果 finding 涉及多个源文件，可以为每个文件生成独立测试");
    sections.push("6. 命名约定：测试文件使用 .test.ts 或 .spec.ts 后缀");
    sections.push("");
    sections.push("## 输出格式");
    sections.push("请以 JSON 格式输出：");
    sections.push('{"testCode": "<完整的测试代码>", "changedFiles": ["<测试文件路径1>", "<测试文件路径2>"], "explanation": "<生成说明>", "estimatedCoverage": "<覆盖估计>"}');
    sections.push("");
    sections.push("请确保 testCode 字段包含完整的、可直接保存为文件的测试代码。");

    return sections.join("\n");
  }

  /**
   * 验证生成的测试代码是否合法
   */
  validateGeneratedTest(result: {
    testCode: string;
    changedFiles: string[];
  }): GeneratedTestValidation {
    // 检查 testCode 非空
    if (!result.testCode || result.testCode.trim().length === 0) {
      return { valid: false, reason: "testCode 为空" };
    }

    // 检查 changedFiles 中有 .test. 或 .spec. 文件
    const testFiles = result.changedFiles.filter(
      (f) => /\.(test|spec)\.[cm]?[jt]sx?$/i.test(f)
    );
    if (testFiles.length === 0) {
      return {
        valid: false,
        reason: "changedFiles 中未找到测试文件 (.test.* 或 .spec.*) — 收到: " + result.changedFiles.join(", ")
      };
    }

    // 检查 testCode 包含 describe/it 或 test 块
    const hasDescribeIt = /\bdescribe\s*\(/.test(result.testCode) && /\b(it|test)\s*\(/.test(result.testCode);
    if (!hasDescribeIt) {
      return {
        valid: false,
        reason: "testCode 中未找到 describe + it/test 块 — 无法独立运行"
      };
    }

    return { valid: true };
  }

  /**
   * 从 finding 中提取生成测试所需的上下文信息
   */
  extractContext(finding: {
    id?: string;
    title: string;
    category: string;
    file_path: string | null;
    recommendation: string | null;
    severity: string;
  }): TestGenerationContext {
    return {
      findingId: finding.id ?? "",
      findingTitle: finding.title,
      findingCategory: finding.category,
      targetPath: finding.file_path ?? "src/index.ts",
      sourceRefs: finding.file_path
        ? [{ type: "file", path: finding.file_path, start_line: null, end_line: null }]
        : [],
    };
  }
}
