import { Injectable, Logger, Inject } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  ComplianceReport,
  ComplianceReportType,
  ControlEvaluation,
  ControlAssessment,
  ComplianceScore
} from "./enterprise-models";

// ============================================================
// 合规报告服务 — SOC2 / ISO 27001 控制评估
// ============================================================

@Injectable()
export class ComplianceService {
  private readonly logger = new Logger(ComplianceService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 生成合规报告
   * @param orgId 组织 ID
   * @param reportType 报告类型（soc2 / iso27001）
   */
  async generateComplianceReport(
    orgId: string,
    reportType: ComplianceReportType
  ): Promise<ComplianceReport> {
    this.logger.log(`[generateComplianceReport] 为组织 ${orgId} 生成 ${reportType} 合规报告`);

    const reportId = `compliance_${orgId}_${reportType}_${Date.now()}`;

    // 1. 评估控制项
    const controls = reportType === "soc2"
      ? this.evaluateSOC2Controls(orgId)
      : this.evaluateISO27001Controls(orgId);

    // 2. 计算合规评分
    const score = this.calculateScore(controls);

    // 3. 提取发现项
    const findings = this.extractFindings(controls);

    const report: ComplianceReport = {
      id: reportId,
      orgId,
      reportType,
      status: "completed",
      generatedAt: new Date().toISOString(),
      controls,
      score,
      findings,
      validUntil: this.calculateValidUntil()
    };

    // TODO: 持久化报告
    // await this.store.saveComplianceReport(report);

    // TODO: 追加审计日志
    // await this.store.appendAuditLog({
    //   organizationId: orgId,
    //   actorType: "system",
    //   action: `compliance.${reportType}.generated`,
    //   resourceType: "compliance_report",
    //   resourceId: reportId,
    //   metadata: { score: score.overall, passed: score.passedControls, failed: score.failedControls }
    // });

    return report;
  }

  /**
   * 获取组织的最新合规评分
   * @param orgId 组织 ID
   */
  async getComplianceScore(orgId: string): Promise<ComplianceScore> {
    this.logger.log(`[getComplianceScore] 获取组织 ${orgId} 合规评分`);

    // TODO: 从存储获取最新评分
    // const latestReport = await this.store.getLatestComplianceReport(orgId);

    // 占位：返回综合评估
    const soc2Controls = this.evaluateSOC2Controls(orgId);
    const isoControls = this.evaluateISO27001Controls(orgId);
    const allControls = [...soc2Controls, ...isoControls];

    return this.calculateScore(allControls);
  }

  // ============================================================
  // SOC2 控制评估
  // ============================================================

  /**
   * 评估 SOC2 信任服务标准
   * 覆盖：安全、可用性、处理完整性、机密性、隐私
   */
  evaluateSOC2Controls(orgId: string): ControlEvaluation[] {
    // SOC 2 Trust Service Criteria (TSC) - 简化版关键控制项
    const controls: ControlEvaluation[] = [
      // === 安全 (Security / CC1-CC9) ===
      {
        controlId: "SOC2-CC1.1",
        category: "security",
        description: "管理层是否设立了明确的安全治理结构",
        assessment: this.assessGovernance(orgId),
        details: "检查组织是否有明确的安全策略和管理员角色",
        evidence: "基于 RBAC 角色配置和组织成员管理进行评估"
      },
      {
        controlId: "SOC2-CC2.1",
        category: "security",
        description: "系统安全风险评估流程",
        assessment: this.assessRiskManagement(orgId),
        details: "检查是否启用了 PR 分析和安全规则扫描",
        evidence: "基于仓库规则配置和安全隐患检测进行评估"
      },
      {
        controlId: "SOC2-CC6.1",
        category: "security",
        description: "逻辑和物理访问控制",
        assessment: this.assessAccessControl(orgId),
        details: "检查 RBAC 权限模型、SSO 配置和成员访问控制",
        evidence: "基于角色权限配置和 SSO 状态进行评估"
      },
      {
        controlId: "SOC2-CC6.6",
        category: "security",
        description: "最小权限原则实施",
        assessment: this.assessLeastPrivilege(orgId),
        details: "检查是否合理使用角色并遵循最小权限原则",
        evidence: "基于用户角色分配和权限范围进行评估"
      },
      {
        controlId: "SOC2-CC7.1",
        category: "security",
        description: "系统监控和异常检测",
        assessment: this.assessMonitoringCapability(orgId),
        details: "检查是否启用了审计日志和异常检测",
        evidence: "基于审计日志记录和风险检测能力进行评估"
      },
      {
        controlId: "SOC2-CC8.1",
        category: "security",
        description: "变更管理流程",
        assessment: this.assessChangeManagement(orgId),
        details: "检查 PR 审查流程、批准要求、规则执行是否到位",
        evidence: "基于仓库规则配置和 PR 审查流程进行评估"
      },

      // === 可用性 (Availability) ===
      {
        controlId: "SOC2-A1.1",
        category: "availability",
        description: "系统可用性监控和恢复能力",
        assessment: this.assessDeploymentControls(orgId),
        details: "检查发布流程、回滚计划和监控能力",
        evidence: "基于发布管理、回滚计划和监控配置进行评估"
      },

      // === 处理完整性 (Processing Integrity) ===
      {
        controlId: "SOC2-PI1.1",
        category: "processing_integrity",
        description: "代码质量保证和完整性验证",
        assessment: this.assessQualityAssurance(orgId),
        details: "检查 PR 规则检查、分析作业和测试覆盖",
        evidence: "基于代码审查规则和分析报告覆盖率进行评估"
      },

      // === 机密性 (Confidentiality) ===
      {
        controlId: "SOC2-C1.1",
        category: "confidentiality",
        description: "敏感信息保护措施",
        assessment: this.assessDataProtection(orgId),
        details: "检查密钥扫描、敏感数据检测和访问控制",
        evidence: "基于安全规则配置和数据保护措施进行评估"
      },

      // === 隐私 (Privacy) ===
      {
        controlId: "SOC2-P1.1",
        category: "privacy",
        description: "数据驻留和隐私合规",
        assessment: this.assessPrivacyControls(orgId),
        details: "检查数据驻留配置和 GDPR/个人信息保护合规",
        evidence: "基于数据驻留配置和隐私保护策略进行评估"
      }
    ];

    return controls;
  }

  /**
   * 评估 ISO 27001 Annex A 控制项
   */
  evaluateISO27001Controls(orgId: string): ControlEvaluation[] {
    const controls: ControlEvaluation[] = [
      // === A.5 信息安全策略 ===
      {
        controlId: "ISO-A.5.1.1",
        category: "security",
        description: "信息安全策略文档",
        assessment: this.assessPolicyExistence(orgId),
        details: "检查组织安全策略和规则配置",
        evidence: "基于组织规则和策略配置进行评估"
      },

      // === A.6 信息安全组织 ===
      {
        controlId: "ISO-A.6.1.1",
        category: "security",
        description: "信息安全角色和职责",
        assessment: this.assessGovernance(orgId),
        details: "检查 RBAC 角色和责任分配",
        evidence: "基于角色定义和成员管理进行评估"
      },

      // === A.8 资产管理 ===
      {
        controlId: "ISO-A.8.1.1",
        category: "security",
        description: "资产清单",
        assessment: this.assessAssetManagement(orgId),
        details: "检查仓库资产管理和分类",
        evidence: "基于仓库注册和管理进行评估"
      },

      // === A.9 访问控制 ===
      {
        controlId: "ISO-A.9.1.1",
        category: "security",
        description: "访问控制策略",
        assessment: this.assessAccessControl(orgId),
        details: "检查 SSO、RBAC、MFA 实施情况",
        evidence: "基于 SSO 配置和 RBAC 权限模型进行评估"
      },
      {
        controlId: "ISO-A.9.2.3",
        category: "security",
        description: "最小权限管理",
        assessment: this.assessLeastPrivilege(orgId),
        details: "检查用户权限是否遵循最小权限原则",
        evidence: "基于角色权限范围进行评估"
      },

      // === A.12 操作安全 ===
      {
        controlId: "ISO-A.12.1.1",
        category: "processing_integrity",
        description: "操作程序和职责",
        assessment: this.assessOperationalProcedures(orgId),
        details: "检查 PR 审查流程和发布管理操作规范",
        evidence: "基于仓库规则和审批流程进行评估"
      },
      {
        controlId: "ISO-A.12.4.1",
        category: "security",
        description: "事件日志记录",
        assessment: this.assessAuditLogging(orgId),
        details: "检查审计日志完整性和保留策略",
        evidence: "基于审计日志记录进行分析"
      },
      {
        controlId: "ISO-A.12.6.1",
        category: "security",
        description: "技术漏洞管理",
        assessment: this.assessVulnerabilityManagement(orgId),
        details: "检查依赖扫描和安全隐患检测能力",
        evidence: "基于规则配置和扫描结果进行评估"
      },

      // === A.14 系统获取、开发和维护 ===
      {
        controlId: "ISO-A.14.2.1",
        category: "processing_integrity",
        description: "安全开发策略",
        assessment: this.assessSecureDevelopment(orgId),
        details: "检查代码审查规则和安全开发最佳实践",
        evidence: "基于 PR 分析规则和测试要求进行评估"
      },
      {
        controlId: "ISO-A.14.2.5",
        category: "processing_integrity",
        description: "系统变更控制流程",
        assessment: this.assessChangeManagement(orgId),
        details: "检查变更审批和发布流程",
        evidence: "基于仓库规则和发布管理进行评估"
      },

      // === A.16 信息安全事件管理 ===
      {
        controlId: "ISO-A.16.1.1",
        category: "security",
        description: "安全事件响应责任和程序",
        assessment: this.assessIncidentResponse(orgId),
        details: "检查安全发现项的处理和响应流程",
        evidence: "基于分析报告发现项和反馈流程进行评估"
      },

      // === A.17 业务连续性 ===
      {
        controlId: "ISO-A.17.1.1",
        category: "availability",
        description: "业务连续性规划",
        assessment: this.assessDeploymentControls(orgId),
        details: "检查发布回滚计划和灾难恢复能力",
        evidence: "基于回滚计划和部署控制评估"
      },

      // === A.18 合规 ===
      {
        controlId: "ISO-A.18.1.1",
        category: "confidentiality",
        description: "法律法规和合同要求的识别",
        assessment: this.assessRegulatoryCompliance(orgId),
        details: "检查合规报告和数据驻留配置",
        evidence: "基于数据驻留配置和合规评估"
      }
    ];

    return controls;
  }

  // ============================================================
  // 私有评估方法（占位实现，生产环境需对接实际数据）
  // ============================================================

  /** 评估安全治理结构 */
  private assessGovernance(_orgId: string): ControlAssessment {
    // TODO: 检查是否有 owner/admin 角色配置，安全策略文档
    return "pass";
  }

  /** 评估风险管理 */
  private assessRiskManagement(_orgId: string): ControlAssessment {
    // TODO: 检查 PR 分析规则和安全扫描启用状态
    return "pass";
  }

  /** 评估访问控制 */
  private assessAccessControl(_orgId: string): ControlAssessment {
    // TODO: 检查 SSO 配置、RBAC 实施、MFA 状态
    return "pass";
  }

  /** 评估最小权限 */
  private assessLeastPrivilege(_orgId: string): ControlAssessment {
    // TODO: 检查是否有过多 admin 用户，权限是否合理
    return "warning";
  }

  /** 评估监控能力 */
  private assessMonitoringCapability(_orgId: string): ControlAssessment {
    // TODO: 检查审计日志、风险检测指标是否启用
    return "pass";
  }

  /** 评估变更管理 */
  private assessChangeManagement(_orgId: string): ControlAssessment {
    // TODO: 检查 PR 规则、审批要求、发布流程
    return "pass";
  }

  /** 评估部署控制 */
  private assessDeploymentControls(_orgId: string): ControlAssessment {
    // TODO: 检查回滚计划和监控配置
    return "warning";
  }

  /** 评估质量保证 */
  private assessQualityAssurance(_orgId: string): ControlAssessment {
    // TODO: 检查规则执行率和测试覆盖率
    return "pass";
  }

  /** 评估数据保护 */
  private assessDataProtection(_orgId: string): ControlAssessment {
    // TODO: 检查密钥扫描、敏感数据检测
    return "warning";
  }

  /** 评估隐私控制 */
  private assessPrivacyControls(_orgId: string): ControlAssessment {
    // TODO: 检查数据驻留配置
    return "warning";
  }

  /** 评估策略存在性 */
  private assessPolicyExistence(_orgId: string): ControlAssessment {
    return "pass";
  }

  /** 评估资产管理 */
  private assessAssetManagement(_orgId: string): ControlAssessment {
    return "pass";
  }

  /** 评估操作流程 */
  private assessOperationalProcedures(_orgId: string): ControlAssessment {
    return "pass";
  }

  /** 评估审计日志 */
  private assessAuditLogging(_orgId: string): ControlAssessment {
    // TODO: 检查审计日志功能是否启用
    return "pass";
  }

  /** 评估漏洞管理 */
  private assessVulnerabilityManagement(_orgId: string): ControlAssessment {
    // TODO: 检查依赖扫描结果
    return "warning";
  }

  /** 评估安全开发 */
  private assessSecureDevelopment(_orgId: string): ControlAssessment {
    return "pass";
  }

  /** 评估事件响应 */
  private assessIncidentResponse(_orgId: string): ControlAssessment {
    return "pass";
  }

  /** 评估法规合规 */
  private assessRegulatoryCompliance(_orgId: string): ControlAssessment {
    // TODO: 检查数据驻留配置、合规报告
    return "warning";
  }

  // ============================================================
  // 计算引擎
  // ============================================================

  /** 计算合规评分（0-100） */
  private calculateScore(controls: ControlEvaluation[]): ComplianceScore {
    const applicableControls = controls.filter((c) => c.assessment !== "not_applicable");

    const totalControls = applicableControls.length;
    const passedControls = applicableControls.filter((c) => c.assessment === "pass").length;
    const failedControls = applicableControls.filter((c) => c.assessment === "fail").length;
    const warningControls = applicableControls.filter((c) => c.assessment === "warning").length;

    // 评分计算：pass = 100%, warning = 50%, fail = 0%
    const overall = totalControls > 0
      ? Math.round(((passedControls * 100) + (warningControls * 50)) / totalControls)
      : 0;

    // 按领域计算
    const byCategory: Record<string, number> = {};
    const categoryControls = new Map<string, ControlEvaluation[]>();

    for (const c of applicableControls) {
      const existing = categoryControls.get(c.category) ?? [];
      existing.push(c);
      categoryControls.set(c.category, existing);
    }

    categoryControls.forEach((catControls, category) => {
      const catTotal = catControls.length;
      const catPassed = catControls.filter((c) => c.assessment === "pass").length;
      const catWarning = catControls.filter((c) => c.assessment === "warning").length;

      byCategory[category] = catTotal > 0
        ? Math.round(((catPassed * 100) + (catWarning * 50)) / catTotal)
        : 0;
    });

    return {
      overall,
      byCategory,
      totalControls,
      passedControls,
      failedControls,
      warningControls
    };
  }

  /** 提取需要关注的发现项 */
  private extractFindings(controls: ControlEvaluation[]): string[] {
    const findings: string[] = [];

    for (const control of controls) {
      if (control.assessment === "fail") {
        findings.push(`[FAIL] ${control.controlId}: ${control.description} — ${control.details}`);
      } else if (control.assessment === "warning") {
        findings.push(`[WARNING] ${control.controlId}: ${control.description} — 建议改进`);
      }
    }

    return findings;
  }

  /** 计算报告有效期（90 天） */
  private calculateValidUntil(): string {
    const date = new Date();
    date.setDate(date.getDate() + 90);
    return date.toISOString();
  }
}
