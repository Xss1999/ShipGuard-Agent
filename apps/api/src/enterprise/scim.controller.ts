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

    const startIndex = startIndexStr ? Math.max(1, parseInt(startIndexStr, 10)) : 1;
    const count = countStr ? Math.min(500, Math.max(1, parseInt(countStr, 10))) : 100;

    // TODO: 从存储层获取用户列表
    // const members = await this.store.listOrganizationMembers(orgId);

    // 占位：返回模拟数据
    const users: SCIMUser[] = [];

    this.logger.log(`[SCIM] 列出用户 (filter=${filter}, startIndex=${startIndex}, count=${count})`);

    return {
      schemas: [SCIM_SCHEMAS.LIST_RESPONSE],
      totalResults: 0,
      startIndex,
      itemsPerPage: count,
      Resources: users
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

    // TODO: 从存储层获取用户
    // const member = await this.store.getOrganizationMember(orgId, userId);
    // const user = await this.store.getUserByEmail(member.userEmail ?? "");

    this.logger.log(`[SCIM] 获取用户 ${userId}`);

    // 占位：返回 404
    const error = this.scimError(`用户 ${userId} 不存在`, 404);
    response.status(404).json(error);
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

    this.logger.log(`[SCIM] 创建用户: userName=${body.userName}, externalId=${body.externalId}`);

    // 验证必填字段
    if (!body.userName || !body.externalId || !body.emails || body.emails.length === 0) {
      const error = this.scimError("缺少必填字段: userName, externalId, emails", 400, "invalidValue");
      response.status(400).json(error);
      return;
    }

    const primaryEmail = body.emails.find((e) => e.primary !== false) ?? body.emails[0];

    // TODO: 创建用户并添加到组织
    // const newUser = await this.store.upsertUser({
    //   provider: "scim",
    //   providerUserId: body.externalId,
    //   email: primaryEmail.value,
    //   name: body.displayName ?? body.userName
    // });

    // 占位：构造 SCIM 用户响应
    const scimUser: SCIMUser = {
      id: `user_${Date.now()}`,
      externalId: body.externalId,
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

    this.logger.log(`[SCIM] 更新用户 ${userId}`);

    // 验证必填字段（SCIM PUT 要求完整的资源表示）
    if (!body.userName || !body.emails || body.emails.length === 0) {
      const error = this.scimError("缺少必填字段: userName, emails", 400, "invalidValue");
      response.status(400).json(error);
      return;
    }

    const primaryEmail = body.emails.find((e) => e.primary !== false) ?? body.emails[0];

    // TODO: 更新用户信息
    // await this.store.updateUser(userId, { ... });

    // 占位：构造更新后的 SCIM 用户响应
    const scimUser: SCIMUser = {
      id: userId,
      externalId: body.externalId ?? userId,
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

    this.logger.log(`[SCIM] 停用用户 ${userId}`);

    // TODO: 从组织停用用户
    // await this.store.deactivateUser(userId);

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
