import { Injectable, Inject, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { joinStableId, stableId } from "../ids";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  RefactorPlanRecord
} from "../persistence/shipguard-store.port";
import type { RefactorPhaseDto } from "@shipguard/shared";

/** 高风险模块关键词 */
const HIGH_RISK_MODULES = [
  "auth",
  "security",
  "payment",
  "billing",
  "permission",
  "access_control",
  "crypto",
  "secrets",
  "credentials",
  "compliance"
];

/** 高风险模块关键词（用于兼容边界检测） */
const COMPATIBILITY_BOUNDARY_KEYWORDS: Array<{ keyword: string; boundary: string }> = [
  { keyword: "api", boundary: "API versioning: ensure backward compatibility for existing consumers" },
  { keyword: "db", boundary: "Database schema: avoid breaking column/table renames without migration" },
  { keyword: "migration", boundary: "Database schema: avoid breaking column/table renames without migration" },
  { keyword: "schema", boundary: "Data serialization: ensure forward/backward compatibility of JSON fields" },
  { keyword: "config", boundary: "Configuration: validate environment variable defaults remain compatible" },
  { keyword: "env", boundary: "Configuration: validate environment variable defaults remain compatible" },
  { keyword: "export", boundary: "Export surface: avoid removing named exports without deprecation period" },
  { keyword: "types", boundary: "Type contracts: non-nullable additions should be optional" },
  { keyword: "dto", boundary: "API contracts: new required fields should be optional with defaults" }
];

@Injectable()
export class RefactorPlannerService {
  private readonly logger = new Logger(RefactorPlannerService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 创建重构计划
   */
  async createPlan(
    orgId: string,
    repoId: string,
    input: {
      goal: string;
      target_modules: string[];
    },
    createdBy?: string
  ): Promise<RefactorPlanRecord> {
    const planId = stableId("refplan", randomUUID());

    // 1. 生成重构阶段拆分
    const phases = this.generatePhases(input.target_modules, input.goal);

    // 2. 识别风险路径
    const riskPaths = this.identifyRiskPaths(input.target_modules);

    // 3. 确定兼容边界
    const compatibilityBoundaries = this.determineCompatibilityBoundaries(
      input.target_modules,
      input.goal
    );

    // 4. 生成 owner 建议（基于文件路径模式）
    const ownerSuggestions = this.generateOwnerSuggestions(input.target_modules);

    const record: Omit<RefactorPlanRecord, "createdAt" | "updatedAt"> = {
      id: planId,
      organizationId: orgId,
      repositoryId: repoId,
      goal: input.goal,
      targetModules: input.target_modules,
      phases: phases as unknown[],
      compatibilityBoundaries: compatibilityBoundaries as unknown[],
      riskPaths: riskPaths as unknown[],
      ownerSuggestions: ownerSuggestions as unknown[],
      status: "draft",
      createdBy: createdBy ?? null
    };

    const result = await this.store.createRefactorPlan(record);

    this.logger.log(
      `Created refactor plan ${planId} for repo ${repoId}: ${input.goal} (${phases.length} phases, ${riskPaths.length} risk paths)`
    );

    return result;
  }

  /**
   * 自动生成阶段拆分
   * 每个模块一个阶段，每阶段估计 ≤ 500 行 diff
   */
  private generatePhases(
    modules: string[],
    _goal: string
  ): RefactorPhaseDto[] {
    if (modules.length === 0) {
      return [
        {
          phase: 1,
          name: "Global Refactor",
          files: [],
          risk_level: "medium",
          rollback_boundary: "Revert entire refactor commit",
          test_plan: ["Run full test suite", "Verify build passes"],
          pr_plan: { title: "Refactor: global changes", estimated_lines: 500 }
        }
      ];
    }

    return modules.map((mod, index) => {
      const riskLevel = this.moduleRiskLevel(mod);
      const filesCount = Math.max(1, Math.ceil(500 / Math.max(1, modules.length))); // estimate

      return {
        phase: index + 1,
        name: `Refactor ${mod}`,
        files: Array.from({ length: Math.min(filesCount, 10) }, (_, i) => {
          // 生成示例文件路径
          const parts = mod.split("/");
          const basePath = parts.length > 1 ? mod : `src/${mod}`;
          const extensions = ["ts", "tsx", "js", "jsx"];
          const ext = extensions[i % extensions.length];
          return `${basePath}/index.${ext}`;
        }),
        risk_level: riskLevel,
        rollback_boundary: `Revert phase ${index + 1} changes via git revert`,
        test_plan: this.generateTestPlan(mod, riskLevel),
        pr_plan: {
          title: `Refactor(${mod}): phase ${index + 1}`,
          estimated_lines: 500
        }
      };
    });
  }

  /**
   * 识别风险路径
   */
  private identifyRiskPaths(modules: string[]): string[] {
    const riskPaths: string[] = [];

    for (const mod of modules) {
      const lower = mod.toLowerCase();
      for (const keyword of HIGH_RISK_MODULES) {
        if (lower.includes(keyword)) {
          riskPaths.push(
            `Module "${mod}" touches ${keyword} — requires extra review, security audit, and rollback plan`
          );
        }
      }
    }

    // 如果没有高风险模块，添加通用低风险说明
    if (riskPaths.length === 0) {
      riskPaths.push("No high-risk modules identified — standard review sufficient");
    }

    return riskPaths;
  }

  /**
   * 确定兼容边界
   */
  private determineCompatibilityBoundaries(
    modules: string[],
    _goal: string
  ): string[] {
    const boundaries: Set<string> = new Set();

    for (const mod of modules) {
      const lower = mod.toLowerCase();
      for (const { keyword, boundary } of COMPATIBILITY_BOUNDARY_KEYWORDS) {
        if (lower.includes(keyword)) {
          boundaries.add(boundary);
        }
      }
    }

    // 始终添加通用兼容边界
    boundaries.add("Public API surface: all external-facing functions must retain same input/output contracts");
    boundaries.add("Test suite: all existing tests must continue to pass");

    return Array.from(boundaries);
  }

  /**
   * 生成 owner 建议
   */
  private generateOwnerSuggestions(modules: string[]): string[] {
    const suggestions: string[] = [];

    for (const mod of modules) {
      const parts = mod.split("/");
      const domain = parts[0] || mod;
      suggestions.push(`Module "${mod}": recommend owner from team "${domain}" based on directory structure`);
    }

    return suggestions;
  }

  /**
   * 生成测试计划
   */
  private generateTestPlan(
    moduleName: string,
    riskLevel: "low" | "medium" | "high"
  ): string[] {
    const testPlan: string[] = ["Run existing unit tests"];

    if (riskLevel === "high") {
      testPlan.push("Run full integration test suite");
      testPlan.push("Conduct manual smoke testing");
      testPlan.push("Add new unit tests for refactored logic");
    } else if (riskLevel === "medium") {
      testPlan.push("Run integration tests for affected module");
      testPlan.push("Add regression test for key paths");
    }

    testPlan.push(`Verify module "${moduleName}" behavior unchanged`);

    return testPlan;
  }

  /**
   * 评估模块风险级别
   */
  private moduleRiskLevel(moduleName: string): "low" | "medium" | "high" {
    const lower = moduleName.toLowerCase();
    const highRiskKeywords = HIGH_RISK_MODULES.filter(
      (kw) => kw === "auth" || kw === "security" || kw === "payment" || kw === "billing"
    );

    if (highRiskKeywords.some((kw) => lower.includes(kw))) {
      return "high";
    }
    if (HIGH_RISK_MODULES.some((kw) => lower.includes(kw))) {
      return "medium";
    }
    return "low";
  }

  /**
   * 获取计划详情
   */
  async getPlan(planId: string): Promise<RefactorPlanRecord | null> {
    return this.store.getRefactorPlan(planId);
  }

  /**
   * 列出仓库的重构计划
   */
  async listPlans(repositoryId: string, limit = 20): Promise<RefactorPlanRecord[]> {
    return this.store.listRefactorPlans(repositoryId, limit);
  }

  /**
   * 审批计划
   */
  async approvePlan(planId: string): Promise<void> {
    const plan = await this.store.getRefactorPlan(planId);
    if (!plan) {
      throw new Error("Plan not found");
    }
    if (plan.status !== "draft") {
      throw new Error(`Plan status must be 'draft' to approve, current: ${plan.status}`);
    }
    await this.store.updateRefactorPlanStatus(planId, "approved");
    this.logger.log(`Refactor plan ${planId} approved`);
  }

  /**
   * 取消计划
   */
  async cancelPlan(planId: string): Promise<void> {
    const plan = await this.store.getRefactorPlan(planId);
    if (!plan) {
      throw new Error("Plan not found");
    }
    if (plan.status === "completed" || plan.status === "cancelled") {
      throw new Error(`Plan status '${plan.status}' is already terminal`);
    }
    await this.store.updateRefactorPlanStatus(planId, "cancelled");
    this.logger.log(`Refactor plan ${planId} cancelled`);
  }
}
