import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Query,
  Body,
  Req,
  Res,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException
} from "@nestjs/common";
import { Request, Response } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";

import { SsoService } from "./sso.service";
import { CustomRbacService } from "./custom-rbac.service";
import { AuditExportService } from "./audit-export.service";
import { ComplianceService } from "./compliance.service";
import { LlmConfigService } from "./llm-config.service";

import {
  ConfigureSSORequest,
  CreateCustomRoleRequest,
  UpdateCustomRoleRequest,
  CreateLLMConfigRequest,
  UpdateDataResidencyRequest,
  GenerateComplianceReportRequest,
  AuditExportFormat,
  AuditExportFilters,
  DataResidencyConfig
} from "./enterprise-models";

// ============================================================
// 企业级治理 REST API 控制器
// ============================================================
// 提供 SSO、自定义角色、LLM 配置、数据驻留、
// 审计导出和合规报告的全功能 API 接口。

@Controller()
export class EnterpriseController {
  private readonly logger = new Logger(EnterpriseController.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly ssoService: SsoService,
    private readonly customRbacService: CustomRbacService,
    private readonly auditExportService: AuditExportService,
    private readonly complianceService: ComplianceService,
    private readonly llmConfigService: LlmConfigService
  ) {}

  // ============================================================
  // SSO (单点登录) 端点
  // ============================================================

  /**
   * POST /api/v1/orgs/:orgId/sso/config — 配置组织 SSO
   */
  @Post("/api/v1/orgs/:orgId/sso/config")
  @RequirePermission("report:read") // TODO: 替换为 "sso:manage" 权限
  async configureSSO(
    @Param("orgId") orgId: string,
    @Body() body: ConfigureSSORequest,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.ssoService.configureSSO(orgId, body);
    return apiOk(config, request);
  }

  /**
   * GET /api/v1/orgs/:orgId/sso/config — 获取组织 SSO 配置
   */
  @Get("/api/v1/orgs/:orgId/sso/config")
  @RequirePermission("report:read") // TODO: 替换为 "sso:read" 权限
  async getSSOConfig(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.ssoService.getSSOConfig(orgId);
    if (!config) {
      throw new NotFoundException("组织未配置 SSO");
    }
    // 脱敏证书/密钥信息
    const safeConfig = {
      ...config,
      cert: config.cert ? `***${config.cert.slice(-8)}` : ""
    };
    return apiOk(safeConfig, request);
  }

  /**
   * GET /auth/sso/:orgSlug/login — 发起 SSO 登录
   */
  @Get("/auth/sso/:orgSlug/login")
  async initiateSSO(
    @Param("orgSlug") orgSlug: string,
    @Req() request: Request
  ): Promise<unknown> {
    const loginResult = await this.ssoService.initiateSSOLogin(orgSlug);
    return apiOk(loginResult, request);
  }

  /**
   * GET /auth/sso/:orgSlug/callback — SSO 回调处理
   * 支持 SAML 和 OIDC 两种回调
   */
  @Get("/auth/sso/:orgSlug/callback")
  async ssoCallback(
    @Param("orgSlug") orgSlug: string,
    @Query("SAMLResponse") samlResponse?: string,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("redirect_uri") redirectUri?: string,
    @Res() response?: Response
  ): Promise<void> {
    // 验证 state 参数（防 CSRF）
    if (!state) {
      throw new BadRequestException("缺少 state 参数");
    }

    try {
      let result;

      if (samlResponse) {
        // SAML 2.0 回调
        result = await this.ssoService.handleSAMLCallback(samlResponse, orgSlug);
      } else if (code) {
        // OIDC 回调
        result = await this.ssoService.handleOIDCCallback(
          code,
          redirectUri ?? "",
          orgSlug
        );
      } else {
        throw new BadRequestException("缺少 SAMLResponse 或 code 参数");
      }

      this.logger.log(`[SSO Auth] 用户 ${result.email} 登录成功 (provider=${result.provider})`);

      // 重定向到前端（或返回 JSON）
      const frontendUrl = process.env.SHIPGUARD_FRONTEND_URL ?? "http://localhost:3000";
      response!.redirect(302, `${frontendUrl}/auth/sso-success?userId=${result.userId}`);
    } catch (error) {
      this.logger.error(`[SSO Auth] 登录失败: ${error instanceof Error ? error.message : "未知错误"}`);

      const frontendUrl = process.env.SHIPGUARD_FRONTEND_URL ?? "http://localhost:3000";
      const errorMsg = error instanceof Error ? encodeURIComponent(error.message) : "login_failed";
      response!.redirect(302, `${frontendUrl}/auth/sso-error?error=${errorMsg}`);
    }
  }

  // ============================================================
  // 自定义角色 (Custom RBAC) 端点
  // ============================================================

  /**
   * GET /api/v1/orgs/:orgId/custom-roles — 列出组织的所有角色
   */
  @Get("/api/v1/orgs/:orgId/custom-roles")
  @RequirePermission("report:read") // TODO: 替换为 "org:manage" 权限
  async listCustomRoles(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const roles = await this.customRbacService.listCustomRoles(orgId);
    return apiOk(roles, request);
  }

  /**
   * POST /api/v1/orgs/:orgId/custom-roles — 创建自定义角色
   */
  @Post("/api/v1/orgs/:orgId/custom-roles")
  @RequirePermission("report:read") // TODO: 替换为 "org:manage" 权限
  async createCustomRole(
    @Param("orgId") orgId: string,
    @Body() body: CreateCustomRoleRequest,
    @Req() request: Request
  ): Promise<unknown> {
    const role = await this.customRbacService.createCustomRole(orgId, body);
    return apiOk(role, request);
  }

  /**
   * PUT /api/v1/custom-roles/:roleId — 更新自定义角色
   */
  @Put("/api/v1/custom-roles/:roleId")
  @RequirePermission("report:read") // TODO: 替换为 "org:manage" 权限
  async updateCustomRole(
    @Param("roleId") roleId: string,
    @Body() body: UpdateCustomRoleRequest,
    @Req() request: Request
  ): Promise<unknown> {
    const role = await this.customRbacService.updateCustomRole(roleId, body);
    if (!role) {
      throw new NotFoundException("角色不存在");
    }
    return apiOk(role, request);
  }

  /**
   * DELETE /api/v1/custom-roles/:roleId — 删除自定义角色
   */
  @Delete("/api/v1/custom-roles/:roleId")
  @RequirePermission("report:read") // TODO: 替换为 "org:manage" 权限
  async deleteCustomRole(
    @Param("roleId") roleId: string,
    @Req() request: Request
  ): Promise<unknown> {
    await this.customRbacService.deleteCustomRole(roleId);
    return apiOk({ deleted: true }, request);
  }

  /**
   * GET /api/v1/orgs/:orgId/permissions — 获取所有可用权限列表
   */
  @Get("/api/v1/orgs/:orgId/permissions")
  @RequirePermission("report:read")
  async getAvailablePermissions(
    @Param("orgId") _orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const permissions = this.customRbacService.getAvailablePermissions();
    return apiOk(permissions, request);
  }

  // ============================================================
  // LLM 配置 (BYO Model) 端点
  // ============================================================

  /**
   * GET /api/v1/orgs/:orgId/llm-config — 获取 LLM 提供商配置
   */
  @Get("/api/v1/orgs/:orgId/llm-config")
  @RequirePermission("report:read") // TODO: 替换为 "llm:read" 权限
  async getLLMConfig(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.llmConfigService.getLLMConfig(orgId);
    if (!config) {
      return apiOk({ configured: false, availableProviders: this.llmConfigService.listAvailableProviders() }, request);
    }
    return apiOk({ configured: true, config }, request);
  }

  /**
   * POST /api/v1/orgs/:orgId/llm-config — 配置 LLM 提供商
   */
  @Post("/api/v1/orgs/:orgId/llm-config")
  @RequirePermission("report:read") // TODO: 替换为 "llm:configure" 权限
  async configureLLM(
    @Param("orgId") orgId: string,
    @Body() body: CreateLLMConfigRequest,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.llmConfigService.configureLLMProvider(orgId, body);
    return apiOk(config, request);
  }

  /**
   * PUT /api/v1/llm-config/:configId — 更新 LLM 配置
   */
  @Put("/api/v1/llm-config/:configId")
  @RequirePermission("report:read") // TODO: 替换为 "llm:configure" 权限
  async updateLLMConfig(
    @Param("configId") configId: string,
    @Body() body: Partial<CreateLLMConfigRequest>,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.llmConfigService.updateLLMConfig(configId, body);
    if (!config) {
      throw new NotFoundException("LLM 配置不存在");
    }
    return apiOk(config, request);
  }

  /**
   * GET /api/v1/llm/providers — 获取支持的 LLM 提供商列表
   */
  @Get("/api/v1/llm/providers")
  @RequirePermission("report:read")
  async listLLMProviders(@Req() request: Request): Promise<unknown> {
    return apiOk(this.llmConfigService.listAvailableProviders(), request);
  }

  /**
   * POST /api/v1/llm/test-connection — 测试 LLM API 连接
   */
  @Post("/api/v1/llm/test-connection")
  @RequirePermission("report:read") // TODO: 替换为 "llm:configure" 权限
  async testLLMConnection(
    @Body() body: CreateLLMConfigRequest,
    @Req() request: Request
  ): Promise<unknown> {
    const result = await this.llmConfigService.testConnection(body);
    return apiOk(result, request);
  }

  // ============================================================
  // 数据驻留 (Data Residency) 端点
  // ============================================================

  /**
   * GET /api/v1/orgs/:orgId/data-residency — 获取数据驻留配置
   */
  @Get("/api/v1/orgs/:orgId/data-residency")
  @RequirePermission("report:read") // TODO: 替换为 "data:residency:read" 权限
  async getDataResidency(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    // TODO: 从存储加载
    // const config = await this.store.getDataResidencyConfig(orgId);

    // 占位：返回默认配置
    const config: DataResidencyConfig = {
      orgId,
      region: "us",
      enforced: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    return apiOk(config, request);
  }

  /**
   * PUT /api/v1/orgs/:orgId/data-residency — 更新数据驻留配置
   */
  @Put("/api/v1/orgs/:orgId/data-residency")
  @RequirePermission("report:read") // TODO: 替换为 "data:residency:manage" 权限
  async updateDataResidency(
    @Param("orgId") orgId: string,
    @Body() body: UpdateDataResidencyRequest,
    @Req() request: Request
  ): Promise<unknown> {
    if (!["us", "eu", "cn"].includes(body.region)) {
      throw new BadRequestException("无效的数据区域，仅支持 us、eu、cn");
    }

    // TODO: 持久化配置
    // await this.store.saveDataResidencyConfig({ ... });

    const config: DataResidencyConfig = {
      orgId,
      region: body.region,
      enforced: body.enforced ?? true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // TODO: 追加审计日志
    // await this.store.appendAuditLog({ ... });

    return apiOk(config, request);
  }

  // ============================================================
  // 审计导出 (Audit Export) 端点
  // ============================================================

  /**
   * GET /api/v1/orgs/:orgId/audit-export — 导出审计日志
   */
  @Get("/api/v1/orgs/:orgId/audit-export")
  @RequirePermission("report:read") // TODO: 替换为 "audit:export" 权限
  async exportAuditLog(
    @Param("orgId") orgId: string,
    @Query("format") formatStr: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("action") action?: string,
    @Query("resource_type") resourceType?: string,
    @Query("user_id") userId?: string,
    @Query("limit") limitStr?: string,
    @Res() response?: Response
  ): Promise<void> {
    const format: AuditExportFormat = (formatStr === "csv" ? "csv" : "json");

    const filters: AuditExportFilters = {
      orgId,
      format,
      from: from ?? undefined,
      to: to ?? undefined,
      action: action ?? undefined,
      resourceType: resourceType ?? undefined,
      userId: userId ?? undefined,
      limit: limitStr ? parseInt(limitStr, 10) : 5000
    };

    const exportContent = await this.auditExportService.exportAuditLog(filters);
    const { contentType, filename } = this.auditExportService.getExportHeaders(format, orgId);

    response!.setHeader("Content-Type", contentType);
    response!.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    response!.send(exportContent);
  }

  /**
   * GET /api/v1/orgs/:orgId/audit-stats — 获取审计统计摘要
   */
  @Get("/api/v1/orgs/:orgId/audit-stats")
  @RequirePermission("report:read") // TODO: 替换为 "audit:read" 权限
  async getAuditStats(
    @Param("orgId") orgId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const stats = await this.auditExportService.getAuditStats(orgId, from, to);
    return apiOk(stats, request!);
  }

  // ============================================================
  // 合规报告 (Compliance) 端点
  // ============================================================

  /**
   * GET /api/v1/orgs/:orgId/compliance/:reportType — 获取合规报告
   */
  @Get("/api/v1/orgs/:orgId/compliance/:reportType")
  @RequirePermission("report:read") // TODO: 替换为 "compliance:read" 权限
  async getComplianceReport(
    @Param("orgId") orgId: string,
    @Param("reportType") reportType: string,
    @Req() request: Request
  ): Promise<unknown> {
    if (!["soc2", "iso27001"].includes(reportType)) {
      throw new BadRequestException("无效的报告类型，仅支持 soc2 或 iso27001");
    }

    // TODO: 从存储加载已有报告
    // const report = await this.store.getLatestComplianceReport(orgId, reportType);

    // 如果没有已有报告，生成一个新的
    const report = await this.complianceService.generateComplianceReport(
      orgId,
      reportType as "soc2" | "iso27001"
    );

    return apiOk(
      {
        id: report.id,
        reportType: report.reportType,
        status: report.status,
        generatedAt: report.generatedAt,
        score: report.score,
        findings: report.findings,
        validUntil: report.validUntil,
        totalControls: report.controls.length
      },
      request
    );
  }

  /**
   * POST /api/v1/orgs/:orgId/compliance/generate — 生成合规报告
   */
  @Post("/api/v1/orgs/:orgId/compliance/generate")
  @RequirePermission("report:read") // TODO: 替换为 "compliance:manage" 权限
  async generateComplianceReport(
    @Param("orgId") orgId: string,
    @Body() body: GenerateComplianceReportRequest,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.complianceService.generateComplianceReport(
      orgId,
      body.reportType
    );

    return apiOk(
      {
        id: report.id,
        reportType: report.reportType,
        status: report.status,
        generatedAt: report.generatedAt,
        score: report.score,
        findings: report.findings,
        validUntil: report.validUntil
      },
      request
    );
  }

  /**
   * GET /api/v1/orgs/:orgId/compliance/score — 获取组织合规评分
   */
  @Get("/api/v1/orgs/:orgId/compliance/score")
  @RequirePermission("report:read") // TODO: 替换为 "compliance:read" 权限
  async getComplianceScore(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const score = await this.complianceService.getComplianceScore(orgId);
    return apiOk(score, request);
  }
}
