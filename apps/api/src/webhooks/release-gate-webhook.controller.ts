import {
  Controller,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Req,
  UnauthorizedException
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { Request } from "express";
import { ReleaseGateService } from "../release-gate.service";
import { apiOk } from "../common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  ReleaseRecord
} from "../persistence/shipguard-store.port";
import { SHIPGUARD_INTERNAL_API_TOKEN } from "../common/internal-api.guard";

/**
 * CI/CD gate check — 供 GitHub Actions / Jenkins 等 CI/CD 工具调用。
 * 使用 X-ShipGuard-Internal-Token header 认证，绕过 RBAC。
 */
@Controller()
export class ReleaseGateWebhookController {
  constructor(
    @Inject(SHIPGUARD_INTERNAL_API_TOKEN) private readonly expectedToken: string,
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly gateService: ReleaseGateService
  ) {}

  @Get("/webhooks/release-gate/:releaseId")
  async checkGate(
    @Param("releaseId") releaseId: string,
    @Headers("x-shipguard-internal-token") token: string,
    @Req() request: Request
  ): Promise<unknown> {
    // 验证内部 token（与 InternalApiGuard 使用相同逻辑）
    if (!this.isValidToken(token)) {
      throw new UnauthorizedException("Invalid internal token");
    }

    // 获取 release（用于审计日志）
    const release = await this.store.getRelease(releaseId);
    if (!release) {
      throw new NotFoundException("Release not found");
    }

    const gateStatus = await this.gateService.checkGateStatus(releaseId);

    // 追加审计日志
    await this.gateService.appendGateCheckAuditLog(release, gateStatus);

    return apiOk(gateStatus, request);
  }

  /**
   * 使用 timing-safe comparison 验证 token
   */
  private isValidToken(providedToken: string | undefined): boolean {
    if (!providedToken || this.expectedToken === "") {
      return false;
    }
    const provided = Buffer.from(providedToken);
    const expected = Buffer.from(this.expectedToken);
    return (
      provided.length === expected.length &&
      timingSafeEqual(provided, expected)
    );
  }
}
