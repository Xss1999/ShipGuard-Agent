// ============================================================================
// Policy-as-Code Engine — 内置策略模板
// 每个模板定义了推荐的条件、动作和严重性，组织可以覆盖默认值
// ============================================================================

import type { PolicyTemplate } from "./policy-models";

// ---- 模板注册表 ----
/**
 * 所有内置策略模板的 Map
 * key 为模板唯一 slug 名称
 */
export const BUILTIN_POLICY_TEMPLATES: Map<string, PolicyTemplate> = new Map();

/**
 * 注册一个内置策略模板（模板文件加载时自动注册）
 */
function register(template: PolicyTemplate): void {
  BUILTIN_POLICY_TEMPLATES.set(template.name, template);
}

// ========== T1: 高风险路径双审查 ==========
/**
 * 高风险模块（如 services/payment/**, services/auth/**）变更
 * 要求至少 2 名 reviewer 审查通过
 */
const highRiskPathTwoReviewers: PolicyTemplate = {
  name: "high-risk-path-two-reviewers",
  displayName: "高风险路径双审查",
  description:
    "Payment、Auth 等高风险服务模块的变更必须经过至少 2 名 reviewer 审批后放行。",
  defaultCondition: [
    {
      field: "pr.approvedReviewersCount",
      operator: "lt",
      value: 2,
    },
    {
      field: "pr.changedFiles",
      operator: "matches",
      value: "services/(payment|auth)/.*",
    },
  ],
  defaultAction: "block",
  defaultSeverity: "critical",
  tags: ["security", "compliance", "review"],
};
register(highRiskPathTwoReviewers);

// ========== T2: Auth 模块禁止自动合入 ==========
/**
 * 任何涉及 auth 模块的变更不得启用 auto-merge
 */
const authNoAutoMerge: PolicyTemplate = {
  name: "auth-no-auto-merge",
  displayName: "Auth 模块禁止自动合入",
  description:
    "认证/授权模块的任何变更都必须经过人工审查，禁止通过 auto-merge 合入。",
  defaultCondition: [
    {
      field: "pr.autoMergeEnabled",
      operator: "eq",
      value: true,
    },
    {
      field: "pr.changedFiles",
      operator: "matches",
      value: ".*(auth|authentication|authorization|permission|access_control).*",
    },
  ],
  defaultAction: "block",
  defaultSeverity: "critical",
  tags: ["security", "auth", "compliance"],
};
register(authNoAutoMerge);

// ========== T3: 数据库迁移要求 Dry-Run ==========
/**
 * 数据库迁移文件的 PR 必须通过 CI dry-run 检查
 */
const dbMigrationRequireDryRun: PolicyTemplate = {
  name: "db-migration-require-dry-run",
  displayName: "数据库迁移要求 Dry-Run",
  description:
    "包含数据库迁移文件（migrations/** 或 *.sql）的 PR 必须通过 CI dry-run 迁移检查。",
  defaultCondition: [
    {
      field: "ciResults.dryRunMigrationPassed",
      operator: "neq",
      value: true,
    },
    {
      field: "pr.changedFiles",
      operator: "matches",
      value: ".*(migration|migrate|\\.sql$).*",
    },
  ],
  defaultAction: "block",
  defaultSeverity: "critical",
  tags: ["database", "migration", "ci"],
};
register(dbMigrationRequireDryRun);

// ========== T4: 关键服务部署必须 Canary ==========
/**
 * 关键服务（payment, auth, api-gateway）的部署策略必须使用 canary
 */
const criticalServiceRequireCanary: PolicyTemplate = {
  name: "critical-service-require-canary",
  displayName: "关键服务部署必须使用 Canary",
  description:
    "Payment、Auth 等关键服务的部署必须采用 canary 策略，禁止全量一次性部署。",
  defaultCondition: [
    {
      field: "deployment.usesCanary",
      operator: "neq",
      value: true,
    },
    {
      field: "pr.changedFiles",
      operator: "matches",
      value: "services/(payment|auth|api-gateway)/.*",
    },
  ],
  defaultAction: "block",
  defaultSeverity: "high",
  tags: ["deployment", "reliability", "canary"],
};
register(criticalServiceRequireCanary);

// ========== T5: 安全 Finding 阻断合入 ==========
/**
 * 任何严重性 >= high 的安全 finding 阻融合入
 */
const securityFindingBlocksMerge: PolicyTemplate = {
  name: "security-finding-blocks-merge",
  displayName: "安全 Finding 阻断合入",
  description:
    "当分析报告中发现严重性为 high 或 critical 的安全 finding 时，阻断 PR 合入。",
  defaultCondition: [
    {
      field: "findings.bySeverity.critical",
      operator: "gt",
      value: 0,
    },
  ],
  defaultAction: "block",
  defaultSeverity: "critical",
  tags: ["security", "findings", "merge"],
};
register(securityFindingBlocksMerge);

// ========== T6: 大变更需求工程计划审批 ==========
/**
 * 变更超过 500 行的 PR 必须附有已审批的工程计划
 */
const largeChangeRequiresPlan: PolicyTemplate = {
  name: "large-change-requires-plan",
  displayName: "大变更需求工程计划审批",
  description:
    "变更行数超过 500 行的 PR 必须提供已审批的工程计划，确保变更经过充分设计评审。",
  defaultCondition: [
    {
      field: "ciResults.hasEngineeringPlanApproval",
      operator: "neq",
      value: true,
    },
    {
      field: "pr.additions",
      operator: "gt",
      value: 500,
    },
  ],
  defaultAction: "require_approval",
  defaultSeverity: "high",
  tags: ["engineering-plan", "large-change", "review"],
};
register(largeChangeRequiresPlan);

// ========== T7: 生产分支禁止直接推送（补充规则） ==========
/**
 * 对 main/master 分支的变更必须来自 PR（不能直接 push）
 * 此规则适用于仓库设置层面，但在 PR 上下文中作为提醒
 */
const noDirectPushToDefaultBranch: PolicyTemplate = {
  name: "no-direct-push-to-default-branch",
  displayName: "禁止直接推送到默认分支",
  description:
    "禁止直接推送到 main/master 等默认分支，所有变更必须通过 Pull Request 合入。",
  defaultCondition: [
    {
      field: "pr.baseBranch",
      operator: "matches",
      value: "^(main|master)$",
    },
    {
      field: "pr.changedFilesCount",
      operator: "gt",
      value: 0,
    },
  ],
  defaultAction: "warn",
  defaultSeverity: "medium",
  tags: ["branch-protection", "compliance"],
};
register(noDirectPushToDefaultBranch);

// ========== T8: CI 失败阻断合入 ==========
/**
 * 任何 CI 检查失败的 PR 得阻断合入
 */
const ciFailureBlocksMerge: PolicyTemplate = {
  name: "ci-failure-blocks-merge",
  displayName: "CI 失败阻断合入",
  description:
    "Pull Request 必须通过所有 CI 检查才能合入，任何失败检查都会阻断。",
  defaultCondition: [
    {
      field: "ciResults.failedChecks",
      operator: "gt",
      value: 0,
    },
  ],
  defaultAction: "block",
  defaultSeverity: "critical",
  tags: ["ci", "quality", "merge"],
};
register(ciFailureBlocksMerge);

// ========== T9: 依赖清单变更要求锁文件同步 ==========
/**
 * package.json / requirements.txt 等变更必须同步更新 lock 文件
 */
const dependencyManifestRequiresLockfile: PolicyTemplate = {
  name: "dependency-manifest-requires-lockfile",
  displayName: "依赖清单变更要求锁文件同步",
  description:
    "当 package.json、requirements.txt 等依赖清单变更时，必须同步更新对应的锁文件（package-lock.json、poetry.lock 等）。",
  defaultCondition: [
    {
      field: "pr.changedFiles",
      operator: "matches",
      value:
        "(package\\.json|requirements\\.txt|Gemfile|Cargo\\.toml|go\\.mod)",
    },
    {
      field: "pr.changedFiles",
      operator: "matches",
      value:
        "(package-lock\\.json|yarn\\.lock|poetry\\.lock|Gemfile\\.lock|Cargo\\.lock|go\\.sum)",
    },
  ],
  defaultAction: "warn",
  defaultSeverity: "medium",
  tags: ["dependencies", "security", "supply-chain"],
};
register(dependencyManifestRequiresLockfile);

// ========== T10: 敏感文件变更通知 ==========
/**
 * .env / credentials 等敏感文件变更发送安全通知
 */
const sensitiveFileChangeNotify: PolicyTemplate = {
  name: "sensitive-file-change-notify",
  displayName: "敏感文件变更通知",
  description:
    "当 .env、credentials、secrets 等敏感文件发生变更时，自动通知安全团队审查。",
  defaultCondition: [
    {
      field: "pr.changedFiles",
      operator: "matches",
      value: ".*(\\.env$|credential|secret|private[_-]?key|\\.pem$).*",
    },
  ],
  defaultAction: "notify",
  defaultSeverity: "high",
  tags: ["security", "secrets", "notification"],
};
register(sensitiveFileChangeNotify);

/**
 * 获取所有内置模板列表
 */
export function listTemplates(): PolicyTemplate[] {
  return Array.from(BUILTIN_POLICY_TEMPLATES.values());
}

/**
 * 按名称获取模板
 */
export function getTemplate(name: string): PolicyTemplate | undefined {
  return BUILTIN_POLICY_TEMPLATES.get(name);
}
