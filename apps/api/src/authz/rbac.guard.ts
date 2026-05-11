import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata
} from "@nestjs/common";
import { Request } from "express";
import { Reflector } from "@nestjs/core";
import { hasPermission, isValidRole } from "./permissions";
import { Permission } from "./permissions";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import {
  userIdFromRequest,
  setResolvedOrgId,
  getResolvedOrgId
} from "../common/user-context";

export const REQUIRE_PERMISSION_KEY = "shipguard:permission";

export const RequirePermission = (permission: Permission) =>
  SetMetadata(REQUIRE_PERMISSION_KEY, permission);

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    const requiredPermission = this.reflector.get<Permission | undefined>(
      REQUIRE_PERMISSION_KEY,
      context.getHandler()
    );

    if (!requiredPermission) {
      return true;
    }

    const userId = userIdFromRequest(request);
    if (!userId) {
      throw new ForbiddenException("User identity required");
    }

    const orgId = this.resolveOrgId(request);
    if (!orgId) {
      throw new ForbiddenException("Organization context required");
    }

    const member = await this.store.getOrganizationMember(orgId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    if (!isValidRole(member.role)) {
      throw new ForbiddenException(`Invalid role: ${member.role}`);
    }

    if (!hasPermission(member.role, requiredPermission)) {
      throw new ForbiddenException(
        `Insufficient permissions. Required: ${requiredPermission}, your role: ${member.role}`
      );
    }

    setResolvedOrgId(request, orgId);

    return true;
  }

  private resolveOrgId(request: Request): string | null {
    const existing = getResolvedOrgId(request);
    if (existing) return existing;

    const params = (request as any).params ?? {};
    if (params.orgId) return params.orgId;

    return null;
  }
}
