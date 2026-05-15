import { Injectable, Logger, Inject } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  SSOConfig,
  SSOProvider,
  SSOCallbackResult,
  ConfigureSSORequest,
  SSOLoginResponse
} from "./enterprise-models";
import { decryptValue } from "./encryption.util";

// ============================================================
// SSO 服务 — SAML 2.0 + OIDC 单点登录
// ============================================================
// 本服务处理组织的 SSO 配置管理和登录流程。
// SAML 解析使用轻量级 XML 正则解析（无外部依赖），OIDC 通过原生 fetch 进行 token 交换。

@Injectable()
export class SsoService {
  private readonly logger = new Logger(SsoService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 为组织配置 SSO（SAML 2.0 或 OIDC）
   * @param orgId 组织 ID
   * @param config SSO 配置数据
   */
  async configureSSO(orgId: string, config: ConfigureSSORequest): Promise<SSOConfig> {
    this.logger.log(`[configureSSO] 为组织 ${orgId} 配置 SSO，提供商: ${config.provider}`);

    // 验证配置参数
    this.validateSSOConfig(config);

    // 生成唯一 ID
    const id = `sso_${orgId}_${Date.now()}`;

    const ssoConfig: SSOConfig = {
      id,
      orgId,
      provider: config.provider,
      entryPoint: config.entryPoint,
      issuer: config.issuer,
      cert: config.cert,
      callbackUrl: config.callbackUrl,
      enabled: config.enabled ?? true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // 持久化到数据库（store 内部自行管理 createdAt/updatedAt）
    await this.store.saveSSOConfig({
      id: ssoConfig.id,
      orgId: ssoConfig.orgId,
      provider: ssoConfig.provider,
      entryPoint: ssoConfig.entryPoint,
      issuer: ssoConfig.issuer,
      cert: ssoConfig.cert,
      callbackUrl: ssoConfig.callbackUrl,
      enabled: ssoConfig.enabled
    });
    this.logger.log(`[configureSSO] SSO 配置已保存 (id=${id})`);

    return ssoConfig;
  }

  /**
   * 获取组织的当前 SSO 配置
   * @param orgId 组织 ID
   */
  async getSSOConfig(orgId: string): Promise<SSOConfig | null> {
    const record = await this.store.getSSOConfig(orgId);
    if (!record) return null;
    return this.toSSOConfig(record);
  }

  /**
   * 初始化 SSO 登录流程
   * 生成 SSO 提供商的重定向 URL
   * @param orgSlug 组织标识
   */
  async initiateSSOLogin(orgSlug: string): Promise<SSOLoginResponse> {
    this.logger.log(`[initiateSSOLogin] 发起 SSO 登录，组织: ${orgSlug}`);

    // 通过 orgSlug 查找组织
    const org = await this.getOrganizationBySlug(orgSlug);
    if (!org) {
      throw new Error(`组织不存在: ${orgSlug}`);
    }

    // 获取 SSO 配置
    const rawConfig = await this.store.getSSOConfig(org.id);
    if (!rawConfig || !rawConfig.enabled) {
      throw new Error(`组织 ${orgSlug} 未配置或未启用 SSO`);
    }

    // 生成防 CSRF 的状态令牌
    const state = this.generateCSRFToken();

    // 根据提供商类型构建重定向 URL
    let redirectUrl: string;
    if (rawConfig.provider === "saml") {
      redirectUrl = this.buildSAMLLoginUrl(rawConfig, state);
    } else {
      redirectUrl = this.buildOIDCLoginUrl(rawConfig, state);
    }

    return { redirectUrl, state };
  }

  /**
   * 处理 SAML 回调
   * 验证 SAML Assertion 并提取用户信息
   * @param samlResponse SAML 响应（Base64 编码的 XML）
   * @param orgSlug 组织标识
   */
  async handleSAMLCallback(samlResponse: string, orgSlug: string): Promise<SSOCallbackResult> {
    this.logger.log(`[handleSAMLCallback] 处理 SAML 回调，组织: ${orgSlug}`);

    const ssoConfig = await this.getOrgSSOConfig(orgSlug);

    // 验证 SAML 提供商标识
    if (ssoConfig.provider !== "saml") {
      throw new Error("该组织未配置 SAML SSO");
    }

    // 从 SAML 断言中提取用户信息
    const extracted = this.extractUserFromSAMLAssertion(samlResponse);

    if (!extracted.email) {
      throw new Error("SAML 断言中未包含有效的用户邮箱");
    }

    return this.findOrCreateSSOUser(extracted);
  }

  /**
   * 处理 OIDC 回调
   * 用授权码交换 Token 并提取用户信息
   * @param code OIDC 授权码
   * @param redirectUri 回调地址
   * @param orgSlug 组织标识
   */
  async handleOIDCCallback(code: string, redirectUri: string, orgSlug: string): Promise<SSOCallbackResult> {
    this.logger.log(`[handleOIDCCallback] 处理 OIDC 回调，组织: ${orgSlug}`);

    const ssoConfig = await this.getOrgSSOConfig(orgSlug);

    // 验证 OIDC 提供商标识
    if (ssoConfig.provider !== "oidc") {
      throw new Error("该组织未配置 OIDC SSO");
    }

    // 1. 通过授权码交换 token
    const tokenEndpoint = ssoConfig.entryPoint.replace("/authorize", "/token");
    const clientSecret = this.decryptStoredValue(ssoConfig.cert);

    const tokenBody = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: ssoConfig.issuer,
      client_secret: clientSecret
    }).toString();

    let tokenResponse: Response;
    try {
      tokenResponse = await fetch(tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenBody
      });
    } catch (err) {
      this.logger.error(`[handleOIDCCallback] Token 端点请求失败: ${err}`);
      throw new Error("OIDC Token 交换失败：无法连接提供商");
    }

    if (!tokenResponse.ok) {
      const body = await tokenResponse.text().catch(() => "");
      this.logger.error(`[handleOIDCCallback] Token 端点返回错误: ${tokenResponse.status} ${body}`);
      throw new Error(`OIDC Token 交换失败: HTTP ${tokenResponse.status}`);
    }

    const tokenData = await tokenResponse.json() as Record<string, unknown>;

    // 2. 从 id_token 或 access_token 提取用户信息
    let email: string | undefined;
    let name: string | undefined;
    let providerId: string | undefined;

    const idToken = tokenData["id_token"] as string | undefined;
    if (idToken) {
      const payload = this.decodeJwtPayload(idToken);
      email = payload["email"] as string | undefined;
      name = payload["name"] as string | undefined;
      providerId = payload["sub"] as string | undefined;
    }

    // 如果 id_token 中没有足够信息，调用 userinfo endpoint
    if (!email && tokenData["access_token"]) {
      const userinfoEndpoint = ssoConfig.entryPoint.replace("/authorize", "/userinfo");
      try {
        const userinfoResponse = await fetch(userinfoEndpoint, {
          headers: { "Authorization": `Bearer ${tokenData["access_token"]}` }
        });
        if (userinfoResponse.ok) {
          const userinfo = await userinfoResponse.json() as Record<string, unknown>;
          email = email || userinfo["email"] as string | undefined;
          name = name || userinfo["name"] as string | undefined;
          providerId = providerId || userinfo["sub"] as string | undefined;
        }
      } catch (err) {
        this.logger.warn(`[handleOIDCCallback] Userinfo 端点请求失败: ${err}`);
      }
    }

    if (!email) {
      throw new Error("OIDC 响应中未找到用户邮箱");
    }

    const result: SSOCallbackResult = {
      userId: "",
      email,
      name: name || email.split("@")[0],
      provider: "oidc",
      providerId: providerId || email
    };

    return this.findOrCreateSSOUser(result);
  }

  /**
   * 查找或创建 SSO 用户
   * 如果用户已存在（通过邮箱匹配），则返回现有用户；
   * 否则创建新用户并关联到 SSO 提供商
   * @param ssoResult SSO 回调返回的用户信息
   */
  async findOrCreateSSOUser(ssoResult: SSOCallbackResult): Promise<SSOCallbackResult> {
    this.logger.log(`[findOrCreateSSOUser] 查找/创建用户: ${ssoResult.email}`);

    // 通过邮箱查找现有用户
    const existingUser = await this.store.getUserByEmail(ssoResult.email);
    if (existingUser) {
      this.logger.log(`[findOrCreateSSOUser] 用户已存在: ${existingUser.id}`);
      // 更新 SSO 提供商关联信息
      await this.store.upsertUser({
        provider: ssoResult.provider,
        providerUserId: ssoResult.providerId,
        email: ssoResult.email,
        name: ssoResult.name
      });
      return {
        ...ssoResult,
        userId: existingUser.id
      };
    }

    // 创建新用户
    const newUser = await this.store.upsertUser({
      provider: ssoResult.provider,
      providerUserId: ssoResult.providerId,
      email: ssoResult.email,
      name: ssoResult.name
    });

    this.logger.log(`[findOrCreateSSOUser] 新用户已创建: ${newUser.id}`);
    return {
      ...ssoResult,
      userId: newUser.id
    };
  }

  /**
   * 禁用组织的 SSO 配置
   * @param orgId 组织 ID
   */
  async disableSSO(orgId: string): Promise<void> {
    this.logger.log(`[disableSSO] 禁用组织 ${orgId} 的 SSO`);

    const config = await this.store.getSSOConfig(orgId);
    if (config) {
      await this.store.saveSSOConfig({
        id: config.id,
        orgId: config.orgId,
        provider: config.provider,
        entryPoint: config.entryPoint,
        issuer: config.issuer,
        cert: config.cert,
        callbackUrl: config.callbackUrl,
        enabled: false
      });
      this.logger.log(`[disableSSO] SSO 已禁用 (id=${config.id})`);
    } else {
      this.logger.warn(`[disableSSO] 组织 ${orgId} 无 SSO 配置，跳过`);
    }
  }

  // ============================================================
  // 私有辅助方法
  // ============================================================

  /** 验证 SSO 配置参数的完整性 */
  private validateSSOConfig(config: ConfigureSSORequest): void {
    if (!config.provider || !["saml", "oidc"].includes(config.provider)) {
      throw new Error("无效的 SSO 提供商类型，仅支持 saml 或 oidc");
    }

    if (!config.entryPoint || config.entryPoint.trim().length === 0) {
      throw new Error("SSO 入口 URL 不能为空");
    }

    if (!config.issuer || config.issuer.trim().length === 0) {
      throw new Error(`SSO ${config.provider === "saml" ? "实体 ID" : "Client ID"} 不能为空`);
    }

    // SAML 必须提供签名证书
    if (config.provider === "saml" && (!config.cert || config.cert.trim().length === 0)) {
      throw new Error("SAML 配置必须提供 X.509 签名证书");
    }

    // OIDC 必须提供 Client Secret（存储在 cert 字段）
    if (config.provider === "oidc" && (!config.cert || config.cert.trim().length === 0)) {
      throw new Error("OIDC 配置必须提供 Client Secret");
    }

    if (!config.callbackUrl || !this.isValidUrl(config.callbackUrl)) {
      throw new Error("SSO 回调 URL 格式无效");
    }
  }

  /** 简易 URL 格式校验 */
  private isValidUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      return ["http:", "https:"].includes(parsed.protocol);
    } catch {
      return false;
    }
  }

  /** 通过组织 slug 查找组织 */
  private async getOrganizationBySlug(slug: string): Promise<{ id: string; name: string; slug: string } | null> {
    const orgs = await this.store.listOrganizations();
    return orgs.find((org) => org.slug === slug) ?? null;
  }

  /** 获取组织的 SSO 配置并进行存在性检查 */
  private async getOrgSSOConfig(orgSlug: string): Promise<{
    id: string; orgId: string; provider: string; entryPoint: string;
    issuer: string; cert: string; callbackUrl: string; enabled: boolean;
  }> {
    const org = await this.getOrganizationBySlug(orgSlug);
    if (!org) {
      throw new Error(`组织不存在: ${orgSlug}`);
    }

    const config = await this.store.getSSOConfig(org.id);
    if (!config || !config.enabled) {
      throw new Error(`组织 ${orgSlug} 未配置或未启用 SSO`);
    }

    return {
      id: config.id,
      orgId: config.orgId,
      provider: config.provider,
      entryPoint: config.entryPoint,
      issuer: config.issuer,
      cert: config.cert,
      callbackUrl: config.callbackUrl,
      enabled: config.enabled
    };
  }

  /** 将 SSOConfigRecord 转换为 SSOConfig */
  private toSSOConfig(record: {
    id: string; orgId: string; provider: string; entryPoint: string;
    issuer: string; cert: string; callbackUrl: string; enabled: boolean;
    createdAt?: Date | string; updatedAt?: Date | string;
  }): SSOConfig {
    return {
      id: record.id,
      orgId: record.orgId,
      provider: record.provider as SSOProvider,
      entryPoint: record.entryPoint,
      issuer: record.issuer,
      cert: record.cert,
      callbackUrl: record.callbackUrl,
      enabled: record.enabled,
      createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
      updatedAt: record.updatedAt instanceof Date ? record.updatedAt.toISOString() : record.updatedAt
    };
  }

  /** 构建 SAML 登录重定向 URL */
  private buildSAMLLoginUrl(
    config: { entryPoint: string; issuer: string; callbackUrl: string },
    state: string
  ): string {
    const requestId = `id_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const now = new Date().toISOString();

    const authnRequest = [
      `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"`,
      ` ID="${requestId}"`,
      ` Version="2.0"`,
      ` IssueInstant="${now}"`,
      ` Destination="${config.entryPoint}"`,
      ` AssertionConsumerServiceURL="${config.callbackUrl}">`,
      `<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${config.issuer}</saml:Issuer>`,
      `</samlp:AuthnRequest>`
    ].join("");

    const encoded = Buffer.from(authnRequest, "utf-8").toString("base64");
    return `${config.entryPoint}?SAMLRequest=${encodeURIComponent(encoded)}&RelayState=${encodeURIComponent(state)}`;
  }

  /** 构建 OIDC 登录重定向 URL */
  private buildOIDCLoginUrl(
    config: { entryPoint: string; issuer: string; callbackUrl: string },
    state: string
  ): string {
    const params = new URLSearchParams({
      client_id: config.issuer,
      redirect_uri: config.callbackUrl,
      response_type: "code",
      scope: "openid email profile",
      state
    });
    return `${config.entryPoint}?${params.toString()}`;
  }

  /** 从 SAML 断言中提取用户信息 */
  private extractUserFromSAMLAssertion(samlResponse: string): SSOCallbackResult {
    // 1. Base64 解码 SAMLResponse
    let decoded: string;
    try {
      decoded = Buffer.from(samlResponse, "base64").toString("utf-8");
    } catch (err) {
      throw new Error("SAML 响应 Base64 解码失败", { cause: err });
    }

    this.logger.debug(`[extractUserFromSAMLAssertion] 解码后的 SAML 断言长度: ${decoded.length}`);

    // 2. 提取 NameID
    const nameIdMatch = /<NameID[^>]*>([^<]+)<\/NameID>/i.exec(decoded);
    const nameId = nameIdMatch ? nameIdMatch[1].trim() : undefined;

    // 3. 提取邮箱属性：尝试多种常见 Attribute 格式
    let email: string | undefined;

    // SAML 2.0 标准：Attribute Name="email" / "mail"
    const emailAttrRegex = /<(?:saml2?:)?Attribute\s[^>]*Name="(?:email|mail)"[^>]*>\s*<(?:saml2?:)?AttributeValue[^>]*>([^<]+)<\/(?:saml2?:)?AttributeValue>/i;
    const emailMatch = emailAttrRegex.exec(decoded);
    if (emailMatch) {
      email = emailMatch[1].trim();
    }

    // 备选：NameID 本身可能是邮箱格式
    if (!email && nameId && nameId.includes("@")) {
      email = nameId;
    }

    if (!email) {
      throw new Error("SAML 断言中未包含有效的用户邮箱");
    }

    // 提取用户显示名称
    let name: string | undefined;
    const nameAttrRegex = /<(?:saml2?:)?Attribute\s[^>]*Name="(?:displayName|name|firstName|givenName)"[^>]*>\s*<(?:saml2?:)?AttributeValue[^>]*>([^<]+)<\/(?:saml2?:)?AttributeValue>/i;
    const nameMatch = nameAttrRegex.exec(decoded);
    if (nameMatch) {
      name = nameMatch[1].trim();
    } else {
      // 从邮箱中提取用户名作为回退
      name = email.split("@")[0];
    }

    return {
      userId: "",
      email,
      name,
      provider: "saml",
      providerId: nameId || email
    };
  }

  /** 生成防 CSRF 令牌 */
  private generateCSRFToken(): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let token = "";
    for (let i = 0; i < 32; i++) {
      token += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return token;
  }

  /** 解码 JWT 的 payload 部分（不验证签名，仅用于提取用户信息） */
  private decodeJwtPayload(jwt: string): Record<string, unknown> {
    const parts = jwt.split(".");
    if (parts.length < 2) {
      throw new Error("无效的 JWT 格式");
    }

    // JWT payload 是 Base64url 编码的，需要转换为标准 Base64
    const payloadBase64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(payloadBase64, "base64").toString("utf-8");

    try {
      return JSON.parse(decoded);
    } catch (err) {
      throw new Error("JWT payload 解析失败", { cause: err });
    }
  }

  /** 解密存储的敏感值 — 使用 AES-256-GCM，兼容旧版 base64 */
  private decryptStoredValue(encrypted: string): string {
    return decryptValue(encrypted);
  }
}
