/**
 * 测试模板定义 — P5-2 Auto Test Generation v1
 *
 * 定义测试类型枚举、框架支持和模板字符串。
 * 模板使用占位符 {{MODULE_PATH}}, {{FUNCTION_NAME}}, {{TEST_CASES}} 等。
 */

export const TEST_TYPES = [
  "regression",     // 回归测试
  "edge_case",      // 边界测试
  "migration",      // 迁移测试
  "compatibility",  // 兼容性测试
  "contract",       // 契约测试
  "snapshot"        // 快照测试
] as const;

export type TestType = (typeof TEST_TYPES)[number];

export const TEST_FRAMEWORKS = ["jest", "vitest"] as const;

export type TestFramework = (typeof TEST_FRAMEWORKS)[number];

/** 测试模板定义 */
export interface TestTemplate {
  type: TestType;
  framework: TestFramework;
  description: string;
  template: string; // 带占位符的模板字符串
}

// ========== Regression 回归测试模板 ==========

const REGRESSION_JEST_TEMPLATE = `/**
 * 回归测试 — 确保修复不会引入新的回归
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 回归测试", () => {
  it("应保持原有行为不变", () => {
    {{TEST_CASES}}
  });
});
`;

const REGRESSION_VITEST_TEMPLATE = `/**
 * 回归测试 — 确保修复不会引入新的回归
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 回归测试", () => {
  it("应保持原有行为不变", () => {
    {{TEST_CASES}}
  });
});
`;

// ========== Edge Case 边界测试模板 ==========

const EDGE_CASE_JEST_TEMPLATE = `/**
 * 边界测试 — 覆盖极端输入和边界条件
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 边界测试", () => {
  it("应处理 null 输入", () => {
    {{NULL_TEST_CASE}}
  });

  it("应处理 undefined 输入", () => {
    {{UNDEFINED_TEST_CASE}}
  });

  it("应处理空值输入", () => {
    {{EMPTY_TEST_CASE}}
  });

  it("应处理极大值输入", () => {
    {{LARGE_VALUE_TEST_CASE}}
  });
});
`;

const EDGE_CASE_VITEST_TEMPLATE = `/**
 * 边界测试 — 覆盖极端输入和边界条件
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 边界测试", () => {
  it("应处理 null 输入", () => {
    {{NULL_TEST_CASE}}
  });

  it("应处理 undefined 输入", () => {
    {{UNDEFINED_TEST_CASE}}
  });

  it("应处理空值输入", () => {
    {{EMPTY_TEST_CASE}}
  });

  it("应处理极大值输入", () => {
    {{LARGE_VALUE_TEST_CASE}}
  });
});
`;

// ========== Migration 迁移测试模板 ==========

const MIGRATION_JEST_TEMPLATE = `/**
 * 迁移测试 — 验证数据/模式迁移的正确性
 *
 * 源: {{SOURCE_SYSTEM}}
 * 目标: {{TARGET_SYSTEM}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */

describe("迁移测试 — {{MIGRATION_NAME}}", () => {
  it("迁移前后数据应一致", () => {
    {{DATA_CONSISTENCY_TEST}}
  });

  it("迁移不应丢失数据", () => {
    {{NO_DATA_LOSS_TEST}}
  });

  it("迁移应处理回滚", () => {
    {{ROLLBACK_TEST}}
  });
});
`;

const MIGRATION_VITEST_TEMPLATE = `/**
 * 迁移测试 — 验证数据/模式迁移的正确性
 *
 * 源: {{SOURCE_SYSTEM}}
 * 目标: {{TARGET_SYSTEM}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";

describe("迁移测试 — {{MIGRATION_NAME}}", () => {
  it("迁移前后数据应一致", () => {
    {{DATA_CONSISTENCY_TEST}}
  });

  it("迁移不应丢失数据", () => {
    {{NO_DATA_LOSS_TEST}}
  });

  it("迁移应处理回滚", () => {
    {{ROLLBACK_TEST}}
  });
});
`;

// ========== Compatibility 兼容性测试模板 ==========

const COMPATIBILITY_JEST_TEMPLATE = `/**
 * 兼容性测试 — 验证跨版本/跨平台兼容性
 *
 * 模块: {{MODULE_PATH}}
 * 接口: {{INTERFACE_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */

describe("{{INTERFACE_NAME}} — 兼容性测试", () => {
  it("应保持向后兼容", () => {
    {{BACKWARD_COMPAT_TEST}}
  });

  it("应兼容旧版输入格式", () => {
    {{LEGACY_INPUT_TEST}}
  });

  it("新版输出应被旧版消费者接受", () => {
    {{LEGACY_CONSUMER_TEST}}
  });
});
`;

const COMPATIBILITY_VITEST_TEMPLATE = `/**
 * 兼容性测试 — 验证跨版本/跨平台兼容性
 *
 * 模块: {{MODULE_PATH}}
 * 接口: {{INTERFACE_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";

describe("{{INTERFACE_NAME}} — 兼容性测试", () => {
  it("应保持向后兼容", () => {
    {{BACKWARD_COMPAT_TEST}}
  });

  it("应兼容旧版输入格式", () => {
    {{LEGACY_INPUT_TEST}}
  });

  it("新版输出应被旧版消费者接受", () => {
    {{LEGACY_CONSUMER_TEST}}
  });
});
`;

// ========== Contract 契约测试模板 ==========

const CONTRACT_JEST_TEMPLATE = `/**
 * 契约测试 — 验证 API/接口契约
 *
 * 端点/接口: {{CONTRACT_PATH}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */

describe("契约测试 — {{CONTRACT_NAME}}", () => {
  it("请求格式应符合契约", () => {
    {{REQUEST_FORMAT_TEST}}
  });

  it("响应格式应符合契约", () => {
    {{RESPONSE_FORMAT_TEST}}
  });

  it("状态码应符合契约", () => {
    {{STATUS_CODE_TEST}}
  });

  it("错误响应格式应符合契约", () => {
    {{ERROR_RESPONSE_TEST}}
  });
});
`;

const CONTRACT_VITEST_TEMPLATE = `/**
 * 契约测试 — 验证 API/接口契约
 *
 * 端点/接口: {{CONTRACT_PATH}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";

describe("契约测试 — {{CONTRACT_NAME}}", () => {
  it("请求格式应符合契约", () => {
    {{REQUEST_FORMAT_TEST}}
  });

  it("响应格式应符合契约", () => {
    {{RESPONSE_FORMAT_TEST}}
  });

  it("状态码应符合契约", () => {
    {{STATUS_CODE_TEST}}
  });

  it("错误响应格式应符合契约", () => {
    {{ERROR_RESPONSE_TEST}}
  });
});
`;

// ========== Snapshot 快照测试模板 ==========

const SNAPSHOT_JEST_TEMPLATE = `/**
 * 快照测试 — 验证输出快照
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 快照测试", () => {
  it("输出应与快照匹配", () => {
    const result = {{FUNCTION_NAME}}({{SNAPSHOT_INPUT}});
    expect(result).toMatchSnapshot();
  });

  it("序列化输出应与快照匹配", () => {
    const result = {{FUNCTION_NAME}}({{SNAPSHOT_INPUT}});
    expect(JSON.stringify(result, null, 2)).toMatchSnapshot();
  });
});
`;

const SNAPSHOT_VITEST_TEMPLATE = `/**
 * 快照测试 — 验证输出快照
 *
 * 模块: {{MODULE_PATH}}
 * 功能: {{FUNCTION_NAME}}
 * 场景: {{SCENARIO_DESCRIPTION}}
 */
import { describe, it, expect } from "vitest";
import { {{FUNCTION_NAME}} } from "{{MODULE_PATH}}";

describe("{{FUNCTION_NAME}} — 快照测试", () => {
  it("输出应与快照匹配", () => {
    const result = {{FUNCTION_NAME}}({{SNAPSHOT_INPUT}});
    expect(result).toMatchSnapshot();
  });

  it("序列化输出应与快照匹配", () => {
    const result = {{FUNCTION_NAME}}({{SNAPSHOT_INPUT}});
    expect(JSON.stringify(result, null, 2)).toMatchSnapshot();
  });
});
`;

// ========== 模板注册表 ==========

const ALL_TEMPLATES: TestTemplate[] = [
  // Regression
  { type: "regression", framework: "jest", description: "确保修复不会引入新的回归 defect", template: REGRESSION_JEST_TEMPLATE },
  { type: "regression", framework: "vitest", description: "确保修复不会引入新的回归 defect", template: REGRESSION_VITEST_TEMPLATE },
  // Edge Case
  { type: "edge_case", framework: "jest", description: "覆盖极端输入和边界条件", template: EDGE_CASE_JEST_TEMPLATE },
  { type: "edge_case", framework: "vitest", description: "覆盖极端输入和边界条件", template: EDGE_CASE_VITEST_TEMPLATE },
  // Migration
  { type: "migration", framework: "jest", description: "验证数据/模式迁移的正确性", template: MIGRATION_JEST_TEMPLATE },
  { type: "migration", framework: "vitest", description: "验证数据/模式迁移的正确性", template: MIGRATION_VITEST_TEMPLATE },
  // Compatibility
  { type: "compatibility", framework: "jest", description: "验证跨版本/跨平台兼容性", template: COMPATIBILITY_JEST_TEMPLATE },
  { type: "compatibility", framework: "vitest", description: "验证跨版本/跨平台兼容性", template: COMPATIBILITY_VITEST_TEMPLATE },
  // Contract
  { type: "contract", framework: "jest", description: "验证 API/接口契约行为", template: CONTRACT_JEST_TEMPLATE },
  { type: "contract", framework: "vitest", description: "验证 API/接口契约行为", template: CONTRACT_VITEST_TEMPLATE },
  // Snapshot
  { type: "snapshot", framework: "jest", description: "验证输出快照一致性", template: SNAPSHOT_JEST_TEMPLATE },
  { type: "snapshot", framework: "vitest", description: "验证输出快照一致性", template: SNAPSHOT_VITEST_TEMPLATE },
];

/**
 * 获取指定类型和框架的测试模板
 */
export function getTemplate(type: TestType, framework: TestFramework): TestTemplate | undefined {
  return ALL_TEMPLATES.find((t) => t.type === type && t.framework === framework);
}

/**
 * 获取指定类型的全部模板
 */
export function getTemplatesByType(type: TestType): TestTemplate[] {
  return ALL_TEMPLATES.filter((t) => t.type === type);
}

/**
 * 获取指定框架的全部模板
 */
export function getTemplatesByFramework(framework: TestFramework): TestTemplate[] {
  return ALL_TEMPLATES.filter((t) => t.framework === framework);
}
