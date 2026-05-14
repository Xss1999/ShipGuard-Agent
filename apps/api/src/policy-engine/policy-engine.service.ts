// ============================================================================
// Policy-as-Code Engine — 策略管理服务
// 负责策略的 CRUD、从模板创建、DSL 校验等
// ============================================================================

import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import { PolicyEvaluatorService } from "./policy-evaluator.service";
import { getTemplate, listTemplates as listAllTemplates } from "./policy-templates";
import type {
  PolicyRecord,
  PolicyCondition,
  CreatePolicyInput,
  UpdatePolicyInput,
  PolicyFilters,
  PolicyListResult,
  PolicyTemplate,
  PolicyEvaluationContext,
} from "./policy-models";
import type { PolicyEvaluationSummary } from "./policy-evaluator.service";
import {
  isValidCondition,
} from "./policy-models";
import type { PolicyOperator } from "./policy-models";

/** 所有合法的操作符 */
const VALID_OPERATORS: PolicyOperator[] = [
  "eq", "neq", "gt", "gte", "lt", "lte",
  "contains", "matches", "in",
];

/** 检查是否为合法的操作符 */
function isValidOperator(op: unknown): op is PolicyOperator {
  if (typeof op !== "string") return false;
  return (VALID_OPERATORS as string[]).includes(op);
}

// ============================================================================
// TODO: 后续接入 SHIPGUARD_STORE 持久化
// 当前使用内存 Map 存储，完整实现需：
//   1. 在 shipguard-store.port.ts 添加 PolicyStore 接口方法
//   2. 在 prisma-shipguard-store.ts 实现 Prisma 持久化
//   3. 在 prisma/schema.prisma 添加 Policy 模型
// ============================================================================

/** 内存策略存储（临时方案） */
const policyStore = new Map<string, PolicyRecord>();

@Injectable()
export class PolicyEngineService {
  private readonly logger = new Logger(PolicyEngineService.name);

  constructor(
    private readonly evaluator: PolicyEvaluatorService
  ) {}

  // ---- 策略 CRUD ----

  /**
   * 创建新策略
   *
   * 校验输入合法性，生成 ID，创建记录。
   */
  async createPolicy(
    orgId: string,
    input: CreatePolicyInput
  ): Promise<PolicyRecord> {
    // 校验条件 DSL 结构
    this.validateConditions(input.condition);

    const policyId = stableId("policy", randomUUID());
    const now = new Date();

    const record: PolicyRecord = {
      id: policyId,
      organizationId: orgId,
      name: input.name.trim(),
      description: input.description.trim(),
      condition: input.condition,
      action: input.action,
      severity: input.severity,
      enabled: input.enabled ?? true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    // TODO: 替换为 this.store.createPolicy(record)
    policyStore.set(policyId, record);

    this.logger.log(
      `创建策略 ${policyId}: "${record.name}" (action=${record.action}, severity=${record.severity}, conditions=${record.condition.length})`
    );

    return record;
  }

  /**
   * 更新策略（版本号 +1）
   *
   * 仅更新传入的非 undefined 字段。condition 变更时重新校验。
   */
  async updatePolicy(
    policyId: string,
    updates: UpdatePolicyInput
  ): Promise<PolicyRecord> {
    const existing = await this.getPolicy(policyId);
    if (!existing) {
      throw new Error(`策略不存在: ${policyId}`);
    }

    // 校验新的条件 DSL
    if (updates.condition !== undefined) {
      this.validateConditions(updates.condition);
    }

    const now = new Date();
    const updated: PolicyRecord = {
      ...existing,
      name: updates.name?.trim() ?? existing.name,
      description: updates.description?.trim() ?? existing.description,
      condition: updates.condition ?? existing.condition,
      action: updates.action ?? existing.action,
      severity: updates.severity ?? existing.severity,
      enabled: updates.enabled ?? existing.enabled,
      version: existing.version + 1,
      updatedAt: now,
    };

    // TODO: 替换为 this.store.updatePolicy(policyId, updated)
    policyStore.set(policyId, updated);

    this.logger.log(
      `更新策略 ${policyId}: 版本 ${updated.version}`
    );

    return updated;
  }

  /**
   * 软删除策略（设置 enabled = false）
   */
  async deletePolicy(policyId: string): Promise<void> {
    const existing = await this.getPolicy(policyId);
    if (!existing) {
      throw new Error(`策略不存在: ${policyId}`);
    }

    // TODO: 替换为 this.store.softDeletePolicy(policyId)
    const disabled: PolicyRecord = {
      ...existing,
      enabled: false,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    policyStore.set(policyId, disabled);

    this.logger.log(`软删除策略 ${policyId}`);
  }

  /**
   * 获取单条策略
   */
  async getPolicy(policyId: string): Promise<PolicyRecord | null> {
    // TODO: 替换为 this.store.getPolicy(policyId)
    return policyStore.get(policyId) ?? null;
  }

  /**
   * 列出组织的策略（支持过滤和分页）
   */
  async listPolicies(
    orgId: string,
    filters?: PolicyFilters,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<PolicyListResult> {
    const limit = Math.min(Math.max(pagination?.limit ?? 20, 1), 100);

    // TODO: 替换为 this.store.listPolicies(orgId, filters, pagination)
    // 当前内存实现
    let allPolicies = Array.from(policyStore.values()).filter(
      (p) => p.organizationId === orgId
    );

    // 应用过滤器
    if (filters?.enabled !== undefined) {
      allPolicies = allPolicies.filter((p) => p.enabled === filters.enabled);
    }
    if (filters?.action) {
      allPolicies = allPolicies.filter((p) => p.action === filters.action);
    }
    if (filters?.severity) {
      allPolicies = allPolicies.filter((p) => p.severity === filters.severity);
    }
    if (filters?.search) {
      const lower = filters.search.toLowerCase();
      allPolicies = allPolicies.filter(
        (p) =>
          p.name.toLowerCase().includes(lower) ||
          p.description.toLowerCase().includes(lower)
      );
    }

    // 按更新时间降序
    allPolicies.sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
    );

    // 游标分页
    let startIndex = 0;
    if (pagination?.cursor) {
      const cursorIdx = allPolicies.findIndex((p) => p.id === pagination.cursor);
      if (cursorIdx !== -1) {
        startIndex = cursorIdx + 1;
      }
    }

    const items = allPolicies.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < allPolicies.length;
    const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;

    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  // ---- 模板操作 ----

  /**
   * 从内置模板创建策略
   *
   * @param orgId 组织 ID
   * @param templateName 模板 slug 名称
   * @param overrides 覆盖模板默认值的字段
   */
  async createFromTemplate(
    orgId: string,
    templateName: string,
    overrides?: Partial<Pick<CreatePolicyInput, "name" | "description" | "action" | "severity" | "enabled">>
  ): Promise<PolicyRecord> {
    const template = getTemplate(templateName);
    if (!template) {
      throw new Error(`模板不存在: ${templateName}`);
    }

    const input: CreatePolicyInput = {
      name: overrides?.name ?? template.displayName,
      description: overrides?.description ?? template.description,
      condition: template.defaultCondition,
      action: overrides?.action ?? template.defaultAction,
      severity: overrides?.severity ?? template.defaultSeverity,
      enabled: overrides?.enabled ?? true,
    };

    this.logger.log(
      `从模板 "${templateName}" 创建策略 (orgId=${orgId})`
    );

    return this.createPolicy(orgId, input);
  }

  /**
   * 获取所有可用内置模板
   */
  listTemplates(): PolicyTemplate[] {
    return listAllTemplates();
  }

  // ---- 策略评估 ----

  /**
   * 评估当前上下文下的所有启用策略
   *
   * 委托给 PolicyEvaluatorService 执行。
   */
  async evaluatePolicies(
    orgId: string,
    context: PolicyEvaluationContext
  ): Promise<PolicyEvaluationSummary> {
    // TODO: 替换为 this.store.listPolicies(orgId, { enabled: true })
    const policies = Array.from(policyStore.values()).filter(
      (p) => p.organizationId === orgId && p.enabled
    );

    return this.evaluator.evaluatePolicies(orgId, policies, context);
  }

  /**
   * 获取组织的所有启用策略（供外部模块调用评估）
   */
  async getEnabledPolicies(orgId: string): Promise<PolicyRecord[]> {
    // TODO: 替换为 this.store.listPolicies(orgId, { enabled: true })
    return Array.from(policyStore.values()).filter(
      (p) => p.organizationId === orgId && p.enabled
    );
  }

  // ---- 校验逻辑 ----

  /**
   * 验证条件 DSL 结构合法性
   *
   * 条件数组不能为空，每个条件必须满足 PolicyCondition 结构。
   */
  private validateConditions(conditions: unknown): asserts conditions is PolicyCondition[] {
    if (!Array.isArray(conditions) || conditions.length === 0) {
      throw new Error("策略条件不能为空数组");
    }

    for (let i = 0; i < conditions.length; i++) {
      const cond = conditions[i];
      if (!isValidCondition(cond)) {
        const details = this.describeConditionError(cond);
        throw new Error(`条件[${i}]非法: ${details}`);
      }

      // 额外校验：matches 操作符要求 value 是合法的正则
      if (cond.operator === "matches" && typeof cond.value === "string") {
        try {
          new RegExp(cond.value);
        } catch {
          throw new Error(
            `条件[${i}] matches 操作符的正则表达式非法: ${cond.value}`
          );
        }
      }
    }
  }

  /**
   * 描述条件校验失败的原因
   */
  private describeConditionError(cond: unknown): string {
    if (!cond || typeof cond !== "object") {
      return "必须是一个对象";
    }
    const c = cond as Record<string, unknown>;
    const issues: string[] = [];

    if (typeof c.field !== "string" || c.field.length === 0) {
      issues.push("field 必须是有效的字符串");
    }
    if (!isValidOperator(c.operator)) {
      const validOps = VALID_OPERATORS;
      if (typeof c.operator === "string" && !(validOps as string[]).includes(c.operator)) {
        issues.push(`operator 必须为 ${validOps.join("|")} 之一`);
      } else if (typeof c.operator !== "string") {
        issues.push("operator 必须为字符串");
      }
    }
    if (c.operator === "matches" && typeof c.value !== "string") {
      issues.push("matches 操作符的 value 必须为字符串（正则表达式）");
    }
    if (c.operator === "in" && !Array.isArray(c.value)) {
      issues.push("in 操作符的 value 必须为数组");
    }
    if (c.value === undefined) {
      issues.push("value 不能为 undefined");
    }

    return issues.length > 0 ? issues.join("; ") : "未知原因";
  }
}
