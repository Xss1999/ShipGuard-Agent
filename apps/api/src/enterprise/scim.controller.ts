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
  Headers,
  HttpStatus,
  Inject,
  Logger
} from "@nestjs/common";
import { Request, Response } from "express";
import { SsoService } from "./sso.service";
import {
  SCIMUser,
  SCIMCreateUserRequest,
  SCIMUpdateUserRequest,
  SCIMListResponse,
  SCIMErrorResponse,
  SCIM_SCHEMAS
} from "./enterprise-models";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";

// ============================================================
// SCIM 2.0 控制器 — 用户自动配置（RFC 7643/7644）
// ============================================================
// 实现 SCIM 2.0 /Users 端点，配合 Okta / Azure AD 等 IdP 的自动用户同步。
// 使用 SCIM Bearer Token 认证，而非 ShipGuard 内部 Token。

@Controller("/scim/v2")
export class ScimController {
  private readonly logger = new Logger(ScimController.name);

  constructor(
    private readonly ssoService: SsoService,
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 验证 SCIM Bearer Token
   * SCIM 端点使用独立的 Bearer Token，由环境变量 SCIM_BEARER_TOKEN 配置
   */
  private validateSCIMToken(request: Request): void {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      const error = this.scimError("缺少 Bearer Token 认证", 401);
      throw { status: 401, response: error };
    }

    const token = authHeader.slice(7);
    const expectedToken = process.env.SCIM_BEARER_TOKEN ?? "scim_dev_token";

    if (token !== expectedToken) {
      const error = this.scimError("无效的 SCIM Bearer Token", 401);
      throw { status: 401, response: error };
    }
  }

  /**
   * 解析请求所属的组织 ID
   * SCIM Bearer Token 不绑定组织，通过请求头或环境变量指定
   */
  private resolveOrgId(request: Request): string {
    const orgId = (request.headers["x-shipguard-org-id"] as string | undefined)
      ?? process.env.SCIM_ORG_ID;
    if (!orgId) {
      const error = this.scimError("Missing x-shipguard-org-id header and SCIM_ORG_ID env var", 400);
      throw { status: 400, response: error };
    }
    return orgId;
  }

  /**
   * GET /scim/v2/Users — 列出用户
   * 支持过滤参数：filter（如 userName eq "xxx"）、startIndex、count
   */
  @Get("Users")
  async listUsers(
    @Query("filter") filter?: string,
    @Query("startIndex") startIndexStr?: string,
    @Query("count") countStr?: string,
    @Req() request?: Request
  ): Promise<SCIMListResponse<SCIMUser>> {
    this.validateSCIMToken(request!);
    const orgId = this.resolveOrgId(request!);

    const startIndex = startIndexStr ? Math.max(1, parseInt(startIndexStr, 10)) : 1;
    const count = countStr ? Math.min(500, Math.max(1, parseInt(countStr, 10))) : 100;

    this.logger.log(`[SCIM] 列出用户 (orgId=${orgId}, filter=${filter}, startIndex=${startIndex}, count=${count})`);

    const members = await this.store.listOrganizationMembers(orgId);

    // SCIM 过滤器：支持 userName eq "xxx" 格式
    let filtered = members;
    if (filter) {
      const eqMatch = filter.match(/^userName\s+eq\s+"(.+)"$/i);
      if (eqMatch) {
        const searchValue = eqMatch[1].toLowerCase();
        filtered = members.filter((m) =>
          (m.userEmail ?? "").toLowerCase() === searchValue
        );
      }
    }

    const totalResults = filtered.length;
    const paged = filtered.slice(startIndex - 1, startIndex - 1 + count);

    const scimUsers: SCIMUser[] = paged.map((m) => ({
      id: m.userId,
      externalId: m.userId,
      userName: m.userEmail ?? "",
      displayName: m.userName ?? m.userId,
      emails: m.userEmail
        ? [{ value: m.userEmail, primary: true, type: "work" }]
        : [],
      active: true,
      schemas: [SCIM_SCHEMAS.USER],
      meta: {
        resourceType: "User",
        created: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
        lastModified: m.updatedAt instanceof Date ? m.updatedAt.toISOString() : String(m.updatedAt)
      }
    }));

    return {
      schemas: [SCIM_SCHEMAS.LIST_RESPONSE],
      totalResults,
      startIndex,
      itemsPerPage: count,
      Resources: scimUsers
    };
  }

  /**
   * GET /scim/v2/Users/:id — 获取单个用户
   */
  @Get("Users/:id")
  async getUser(
    @Param("id") userId: string,
    @Req() request: Request,
    @Res() response: Response
  ): Promise<void> {
    this.validateSCIMToken(request);
    const orgId = this.resolveOrgId(request);

    this.logger.log(`[SCIM] 获取用户 ${userId} (orgId=${orgId})`);

    const member = await this.store.getOrganizationMember(orgId, userId);
    if (!member) {
      const error = this.scimError(`用户 ${userId} 不存在`, 404);
      response.status(404).json(error);
      return;
    }

    const scimUser: SCIMUser = {
      id: member.userId,
      externalId: member.userId,
      userName: member.userEmail ?? "",
      displayName: member.userName ?? member.userId,
      emails: member.userEmail
        ? [{ value: member.userEmail, primary: true, type: "work" }]
        : [],
      active: true,
      schemas: [SCIM_SCHEMAS.USER],
      meta: {
        resourceType: "User",
        created: member.createdAt instanceof Date ? member.createdAt.toISOString() : String(member.createdAt),
        lastModified: member.updatedAt instanceof Date ? member.updatedAt.toISOString() : String(member.updatedAt)
      }
    };

    response.status(200).json(scimUser);
  }

  /**
   * POST /scim/v2/Users — 创建用户
   */
  @Post("Users")
  async createUser(
    @Body() body: SCIMCreateUserRequest,
    @Req() request: Request,
    @Res() response: Response
  ): Promise<void> {
    this.validateSCIMToken(request);
    const orgId = this.resolveOrgId(request);

    this.logger.log(`[SCIM] 创建用户: userName=${body.userName}, externalId=${body.externalId} (orgId=${orgId})`);

    // 验证必填字段
    if (!body.userName || !body.emails || body.emails.length === 0) {
      const error = this.scimError("缺少必填字段: userName, emails", 400, "invalidValue");
      response.status(400).json(error);
      return;
    }

    const primaryEmail = body.emails.find((e) => e.primary !== false) ?? body.emails[0];

    const user = await this.store.upsertUser({
      provider: "scim",
      providerUserId: body.externalId ?? body.userName,
      email: primaryEmail.value,
      name: body.displayName ?? body.userName
    });

    // 将用户加入组织（如果还不是成员）
    try {
      await this.store.addOrganizationMember({
        organizationId: orgId,
        userId: user.id,
        role: "member"
      });
    } catch (err) {
      this.logger.warn(`[SCIM] 用户 ${user.id} 可能已是组织成员，跳过 addOrganizationMember`, err);
    }

    const scimUser: SCIMUser = {
      id: user.id,
      externalId: body.externalId ?? user.id,
      userName: body.userName,
      displayName: body.displayName ?? body.userName,
      emails: [
        { value: primaryEmail.value, primary: true, type: primaryEmail.type ?? "work" }
      ],
      active: body.active ?? true,
      schemas: [SCIM_SCHEMAS.USER],
      meta: {
        resourceType: "User",
        created: new Date().toISOString(),
        lastModified: new Date().toISOString()
      }
    };

    response.status(201).json(scimUser);
  }

  /**
   * PUT /scim/v2/Users/:id — 更新用户
   */
  @Put("Users/:id")
  async updateUser(
    @Param("id") userId: string,
    @Body() body: SCIMUpdateUserRequest,
    @Req() request: Request,
    @Res() response: Response
  ): Promise<void> {
    this.validateSCIMToken(request);
    const orgId = this.resolveOrgId(request);

    this.logger.log(`[SCIM] 更新用户 ${userId} (orgId=${orgId})`);

    // 验证必填字段（SCIM PUT 要求完整的资源表示）
    if (!body.userName || !body.emails || body.emails.length === 0) {
      const error = this.scimError("缺少必填字段: userName, emails", 400, "invalidValue");
      response.status(400).json(error);
      return;
    }

    const primaryEmail = body.emails.find((e) => e.primary !== false) ?? body.emails[0];

    // 获取当前成员信息
    const member = await this.store.getOrganizationMember(orgId, userId);
    if (!member) {
      const error = this.scimError(`用户 ${userId} 不存在`, 404);
      response.status(404).json(error);
      return;
    }

    // 获取现有用户记录以保留 provider 信息
    const existingUser = member.userEmail
      ? await this.store.getUserByEmail(member.userEmail)
      : null;

    // 使用 upsertUser 更新用户数据（保留原有 provider 信息）
    const user = await this.store.upsertUser({
      provider: existingUser?.provider ?? "scim",
      providerUserId: body.externalId ?? existingUser?.providerUserId ?? userId,
      email: primaryEmail.value,
      name: body.displayName ?? body.userName
    });

    // 处理 active 状态变更
    if (body.active === false) {
      try {
        await this.store.removeOrganizationMember(member.id);
      } catch (err) {
        this.logger.warn(`[SCIM] 移除组织成员失败: memberId=${member.id}`, err);
      }
    }

    const scimUser: SCIMUser = {
      id: user.id,
      externalId: body.externalId ?? existingUser?.providerUserId ?? user.id,
      userName: body.userName,
      displayName: body.displayName ?? body.userName,
      emails: [
        { value: primaryEmail.value, primary: true, type: primaryEmail.type ?? "work" }
      ],
      active: body.active ?? true,
      schemas: [SCIM_SCHEMAS.USER],
      meta: {
        resourceType: "User",
        created: new Date().toISOString(),
        lastModified: new Date().toISOString()
      }
    };

    response.status(200).json(scimUser);
  }

  /**
   * DELETE /scim/v2/Users/:id — 停用用户
   * SCIM 删除通常为软删除（设置 active=false），而非物理删除
   */
  @Delete("Users/:id")
  async deleteUser(
    @Param("id") userId: string,
    @Req() request: Request,
    @Res() response: Response
  ): Promise<void> {
    this.validateSCIMToken(request);
    const orgId = this.resolveOrgId(request);

    this.logger.log(`[SCIM] 停用用户 ${userId} (orgId=${orgId})`);

    // 获取成员记录以取得 memberId
    const member = await this.store.getOrganizationMember(orgId, userId);
    if (!member) {
      // 用户不存在时仍返回 204（幂等删除）
      response.status(204).send();
      return;
    }

    await this.store.removeOrganizationMember(member.id);

    // SCIM 删除成功返回 204 No Content
    response.status(204).send();
  }

  // ============================================================
  // Service Provider Configuration（可选）
  // ============================================================

  /**
   * GET /scim/v2/ServiceProviderConfig — 返回 SCIM 服务提供商配置
   */
  @Get("ServiceProviderConfig")
  async getServiceProviderConfig(@Req() request: Request): Promise<unknown> {
    this.validateSCIMToken(request);

    return {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
      documentationUri: "https://docs.shipguard.dev/scim",
      patch: { supported: false },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: 500 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [
        {
          name: "OAuth Bearer Token",
          description: "Authentication scheme using the OAuth Bearer Token Standard",
          specUri: "https://tools.ietf.org/html/rfc6750",
          type: "oauthbearertoken",
          primary: true
        }
      ]
    };
  }

  // ============================================================
  // 私有辅助方法
  // ============================================================

  /** 构造 SCIM 兼容的错误响应 */
  private scimError(detail: string, status: number, scimType?: string): SCIMErrorResponse {
    return {
      schemas: [SCIM_SCHEMAS.ERROR],
      detail,
      status,
      scimType
    };
  }
}
