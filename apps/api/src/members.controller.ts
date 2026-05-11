import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { userIdFromRequest } from "./common/user-context";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { RequirePermission } from "./authz/rbac.guard";
import { isValidRole, ORG_ROLES } from "./authz/permissions";

@Controller("/api/v1/orgs/:orgId/members")
export class MembersController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get()
  @RequirePermission("report:read")
  async list(@Param("orgId") orgId: string, @Req() request: Request): Promise<unknown> {
    const members = await this.store.listOrganizationMembers(orgId);
    return apiOk(
      members.map((m) => ({
        id: m.id,
        user_id: m.userId,
        role: m.role,
        email: m.userEmail,
        name: m.userName,
        avatar_url: m.userAvatarUrl,
        created_at: m.createdAt.toISOString(),
        updated_at: m.updatedAt.toISOString()
      })),
      request
    );
  }

  @Post()
  @RequirePermission("member:invite")
  async add(
    @Param("orgId") orgId: string,
    @Body() body: { user_id?: string; email?: string; role?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const role = body.role ?? "viewer";
    if (!isValidRole(role)) {
      throw new NotFoundException(`Invalid role. Must be one of: ${ORG_ROLES.join(", ")}`);
    }

    if (role === "owner") {
      const currentUserId = userIdFromRequest(request);
      const currentMember = currentUserId
        ? await this.store.getOrganizationMember(orgId, currentUserId)
        : null;
      if (!currentMember || currentMember.role !== "owner") {
        throw new ForbiddenException("Only owners can assign the owner role");
      }
    }

    let userId = body.user_id;
    if (!userId && body.email) {
      const user = await this.store.getUserByEmail(body.email);
      if (!user) {
        throw new NotFoundException("User not found");
      }
      userId = user.id;
    }
    if (!userId) {
      throw new NotFoundException("user_id or email is required");
    }

    const member = await this.store.addOrganizationMember({
      organizationId: orgId,
      userId,
      role
    });

    return apiOk(
      {
        id: member.id,
        user_id: member.userId,
        role: member.role,
        created_at: member.createdAt.toISOString()
      },
      request
    );
  }

  @Patch(":memberId")
  @RequirePermission("member:role")
  async updateRole(
    @Param("orgId") orgId: string,
    @Param("memberId") memberId: string,
    @Body() body: { role?: string },
    @Req() request: Request
  ): Promise<unknown> {
    if (!body.role || !isValidRole(body.role)) {
      throw new NotFoundException(`Invalid role. Must be one of: ${ORG_ROLES.join(", ")}`);
    }

    const target = await this.store.listOrganizationMembers(orgId);
    const targetMember = target.find((m) => m.id === memberId);
    if (!targetMember) {
      throw new NotFoundException("Member not found");
    }

    const currentUserId = userIdFromRequest(request);
    if (targetMember.userId === currentUserId) {
      throw new ForbiddenException("Cannot change your own role");
    }

    if (body.role === "owner") {
      const currentMember = currentUserId
        ? await this.store.getOrganizationMember(orgId, currentUserId)
        : null;
      if (!currentMember || currentMember.role !== "owner") {
        throw new ForbiddenException("Only owners can assign the owner role");
      }
    }

    if (targetMember.role === "owner" && body.role !== "owner") {
      const allMembers = await this.store.listOrganizationMembers(orgId);
      const ownerCount = allMembers.filter((m) => m.role === "owner").length;
      if (ownerCount <= 1) {
        throw new ForbiddenException("Cannot remove the last owner");
      }
    }

    const updated = await this.store.updateOrganizationMemberRole({
      memberId,
      role: body.role
    });

    return apiOk(
      {
        id: updated.id,
        user_id: updated.userId,
        role: updated.role,
        updated_at: updated.updatedAt.toISOString()
      },
      request
    );
  }

  @Delete(":memberId")
  @RequirePermission("member:remove")
  async remove(
    @Param("orgId") orgId: string,
    @Param("memberId") memberId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const members = await this.store.listOrganizationMembers(orgId);
    const target = members.find((m) => m.id === memberId);
    if (!target) {
      throw new NotFoundException("Member not found");
    }

    const currentUserId = userIdFromRequest(request);
    if (target.userId === currentUserId) {
      throw new ForbiddenException("Cannot remove yourself. Use leave organization instead.");
    }

    if (target.role === "owner") {
      const ownerCount = members.filter((m) => m.role === "owner").length;
      if (ownerCount <= 1) {
        throw new ForbiddenException("Cannot remove the last owner");
      }
    }

    await this.store.removeOrganizationMember(memberId);

    return apiOk({ removed: true }, request);
  }
}
