// ============================================================================
// T25 - Autonomous Delivery Workflow — 预定义工作流定义
// 四种预定义工作流，覆盖从标准交付到紧急热修复的完整场景
// ============================================================================

import type {
  WorkflowDefinition,
  WorkflowStepDefinition,
} from "./workflow-models";

// ============================================================================
// 步骤构建辅助函数
// ============================================================================

/**
 * 创建单个步骤定义
 * 所有时间参数使用毫秒（ms）
 */
function s(
  order: number,
  name: WorkflowStepDefinition["name"],
  requiredApproval: boolean,
  timeoutMs: number,
  description: string,
  autoAdvanceCondition?: string
): WorkflowStepDefinition {
  return {
    name,
    order,
    requiredApproval,
    autoAdvanceCondition: autoAdvanceCondition ?? "",
    timeoutMs,
    description,
  };
}

// ============================================================================
// 1. STANDARD_DELIVERY —— 完整 12 步标准交付流水线
// ============================================================================

/** 各个步骤共用超时常量（毫秒，用于注释说明） */
const TIMEOUT_5MIN = 5 * 60 * 1000;   // 5 分钟
const TIMEOUT_10MIN = 10 * 60 * 1000; // 10 分钟
const TIMEOUT_30MIN = 30 * 60 * 1000; // 30 分钟
const TIMEOUT_1H = 60 * 60 * 1000;    // 1 小时
const TIMEOUT_2H = 2 * 60 * 60 * 1000;// 2 小时
const TIMEOUT_24H = 24 * 60 * 60 * 1000; // 24 小时

/** 标准交付流水线 —— 12 步全流程，含人工审核闸门 */
export const STANDARD_DELIVERY: WorkflowDefinition = {
  id: "standard_delivery",
  name: "标准交付流水线",
  description:
    "完整 12 步自动交付流水线，从 Issue 解析到发布后报告，含人工审核闸门",
  defaultTimeoutMs: TIMEOUT_30MIN,
  tags: ["标准", "完整", "推荐"],
  steps: [
    // 1. Issue 解析 —— 自动执行，快速完成
    s(0, "issue_parse", false, TIMEOUT_5MIN, "解析 Issue/需求文本，提取结构化任务描述"),
    // 2. 计划生成 —— 自动执行
    s(1, "plan_generate", false, TIMEOUT_10MIN, "根据解析后的 Issue 生成详细工程计划"),
    // 3. 风险评估 —— 自动执行
    s(2, "risk_assess", false, TIMEOUT_10MIN, "评估工程计划的风险等级和风险路径"),
    // 4. Agent 执行 —— 自动执行，时间较长
    s(3, "agent_implement", false, TIMEOUT_2H, "派发 Agent 任务执行代码实现"),
    // 5. 测试生成 —— 自动执行
    s(4, "test_generate", false, TIMEOUT_30MIN, "自动生成测试用例并执行"),
    // 6. PR 创建 —— 自动执行
    s(5, "pr_create", false, TIMEOUT_10MIN, "创建 Pull Request 并关联计划"),
    // 7. 证据打包 —— 自动执行
    s(6, "evidence_pack", false, TIMEOUT_10MIN, "打包本次变更的证据包（变更文件、测试结果等）"),
    // 8. 人工审核 —— 需要人工审批
    s(7, "human_review", true, TIMEOUT_24H, "等待人工审核并确认变更"),
    // 9. 合并 —— 审批通过后自动执行
    s(8, "merge", false, TIMEOUT_10MIN, "合并 PR 到目标分支"),
    // 10. 发布守卫 —— 自动执行
    s(9, "release_guard", false, TIMEOUT_10MIN, "检查发布守卫条件是否满足"),
    // 11. 发布观察 —— 自动执行，时间较长
    s(10, "observe", false, TIMEOUT_1H, "部署后监控关键指标"),
    // 12. 发布后报告 —— 自动执行
    s(11, "post_report", false, TIMEOUT_10MIN, "生成发布后总结报告"),
  ],
};

// ============================================================================
// 2. QUICK_FIX —— 快速修复流水线（6 步，跳过冗长检查）
// ============================================================================

/** 快速修复流水线 —— 用于非关键的小修小改（如拼写、格式、简单日志修改等） */
export const QUICK_FIX: WorkflowDefinition = {
  id: "quick_fix",
  name: "快速修复流水线",
  description: "6 步精简流水线，跳过风险评估和发布观察，适用于非关键的小型修复",
  defaultTimeoutMs: TIMEOUT_10MIN,
  tags: ["快速", "精简", "小型修复"],
  steps: [
    s(0, "issue_parse", false, TIMEOUT_5MIN, "解析快速修复 Issue"),
    s(1, "agent_implement", false, TIMEOUT_30MIN, "Agent 执行修复"),
    s(2, "test_generate", false, TIMEOUT_10MIN, "生成并运行测试"),
    s(3, "pr_create", false, TIMEOUT_5MIN, "创建 PR"),
    s(4, "human_review", true, TIMEOUT_1H, "快速人工审核"),
    s(5, "merge", false, TIMEOUT_5MIN, "合并 PR"),
  ],
};

// ============================================================================
// 3. HOTFIX_PIPELINE —— 紧急热修复流水线（8 步，加速审批）
// ============================================================================

/** 热修复流水线 —— 用于线上紧急问题修复，包含加速的审批和发布守卫 */
export const HOTFIX_PIPELINE: WorkflowDefinition = {
  id: "hotfix_pipeline",
  name: "热修复流水线",
  description: "8 步紧急修复流水线，加速审批、跳过常规检查，适合线上紧急问题",
  defaultTimeoutMs: TIMEOUT_5MIN,
  tags: ["紧急", "热修复", "加速"],
  steps: [
    s(0, "issue_parse", false, TIMEOUT_5MIN, "解析紧急 Issue"),
    s(1, "risk_assess", false, TIMEOUT_5MIN, "快速风险评估"),
    s(2, "agent_implement", false, TIMEOUT_30MIN, "Agent 快速修复"),
    s(3, "test_generate", false, TIMEOUT_10MIN, "生成并运行关键测试"),
    s(4, "pr_create", false, TIMEOUT_5MIN, "创建热修复 PR"),
    s(5, "evidence_pack", false, TIMEOUT_5MIN, "最小证据包"),
    s(6, "human_review", true, TIMEOUT_10MIN, "加速审批（10 分钟内必须审批）"),
    s(7, "merge", false, TIMEOUT_5MIN, "紧急合并"),
  ],
};

// ============================================================================
// 4. EXPERIMENTAL —— 实验性全自动流水线（12 步，最小人类干预）
// ============================================================================

/** 实验性全自动流水线 —— 仅需最终人工确认，适合沙盒环境或低风险实验 */
export const EXPERIMENTAL: WorkflowDefinition = {
  id: "experimental",
  name: "实验性全自动流水线",
  description: "12 步全自动流水线，最小人类干预，仅最终合并前需人工确认",
  defaultTimeoutMs: TIMEOUT_30MIN,
  tags: ["实验", "全自动", "低风险"],
  steps: [
    s(0, "issue_parse", false, TIMEOUT_5MIN, "Issue 解析"),
    s(1, "plan_generate", false, TIMEOUT_10MIN, "计划生成"),
    s(2, "risk_assess", false, TIMEOUT_10MIN, "风险评估"),
    s(3, "agent_implement", false, TIMEOUT_2H, "Agent 执行"),
    s(4, "test_generate", false, TIMEOUT_30MIN, "测试生成"),
    s(5, "pr_create", false, TIMEOUT_10MIN, "PR 创建"),
    s(6, "evidence_pack", false, TIMEOUT_10MIN, "证据打包"),
    s(7, "human_review", true, TIMEOUT_24H, "最终人工确认"),
    s(8, "merge", false, TIMEOUT_10MIN, "合并"),
    s(9, "release_guard", false, TIMEOUT_10MIN, "发布守卫"),
    s(10, "observe", false, TIMEOUT_1H, "观察"),
    s(11, "post_report", false, TIMEOUT_10MIN, "发布后报告"),
  ],
};

// ============================================================================
// 注册表
// ============================================================================

/** 所有预定义工作流定义映射表 */
export const WORKFLOW_DEFINITIONS: Record<string, WorkflowDefinition> = {
  [STANDARD_DELIVERY.id]: STANDARD_DELIVERY,
  [QUICK_FIX.id]: QUICK_FIX,
  [HOTFIX_PIPELINE.id]: HOTFIX_PIPELINE,
  [EXPERIMENTAL.id]: EXPERIMENTAL,
};

/** 默认工作流定义 ID */
export const DEFAULT_DEFINITION_ID = "standard_delivery";

/**
 * 获取指定 ID 的工作流定义
 * @param definitionId 定义 ID
 * @returns 工作流定义，若未找到则返回 undefined
 */
export function getWorkflowDefinition(
  definitionId: string
): WorkflowDefinition | undefined {
  return WORKFLOW_DEFINITIONS[definitionId];
}

/**
 * 列出所有可用工作流定义
 * @returns 工作流定义列表
 */
export function listWorkflowDefinitions(): WorkflowDefinition[] {
  return Object.values(WORKFLOW_DEFINITIONS);
}
