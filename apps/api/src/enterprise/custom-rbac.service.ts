import { Injectable, Logger, Inject } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  CustomRoleRecord,
  RoleAssignmentRecord,
  AuditLogRecord
} from "../persistence/shipguard-store.port";
import {
  CustomRole,
  CreateCustomRoleRequest,
  UpdateCustomRoleRequest,
  FineGrainedPermission,
  ALL_FINE_GRAINED_PERMISSIONS,
  BUILT_IN_ROLES
} from "./enterprise-models";

// ============================================================
// 自定义 RBAC 服务 — 增强角色权限管理
// ============================================================
// 支持创建/管理自定义角色、细粒度权限检查、权限继承。
// 持久化通过 ShipGuardStore 实现。

@Injectable()
export class CustomRbacService {
  private readonly logger = new Logger(CustomRbacService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  // ============================================================
  // 自定义角色 CRUD
  // ============================================================

  /**
   * 创建自定义角色
   * @param orgId 组织 ID
   * @param name 角色名称（组织内唯一）
   * @param description 角色描述
   * @param permissions 权限列表
   * @param isDefault 是否为默认角色
   */
  async createCustomRole(
    orgId: string,
    request: CreateCustomRoleRequest
  ): Promise<CustomRole> {
    this.logger.log(`[createCustomRole] 为组织 ${orgId} 创建角色: ${request.name}`);

    // 验证权限合法性
    this.validatePermissions(request.permissions);

    // 检查角色名唯一性
    const existingRoles = await this.store.listCustomRoles(orgId);
    if (existingRoles.some((r) => r.name === request.name)) {
      throw new Error(`角色名称 "${request.name}" 已存在`);
    }

    const roleId = `role_${orgId}_${Date.now()}`;

    // 持久化到 Store
    const stored = await this.store.createCustomRole({
      id: roleId,
      orgId,
      name: request.name,
      description: request.description,
      permissions: request.permissions,
      isDefault: request.isDefault ?? false
    });

    // 追加审计日志
    await this.store.appendAuditLog({
      organizationId: orgId,
      actorType: "user",
      action: "custom_role.created",
      resourceType: "custom_role",
      resourceId: roleId,
      metadata: { roleName: request.name, permissions: request.permissions }
    });

    return this.toCustomRole(stored);
  }

  /**
   * 更新自定义角色
   * @param roleId 角色 ID
   * @param updates 更新内容
   */
  async updateCustomRole(roleId: string, updates: UpdateCustomRoleRequest): Promise<CustomRole | null> {
    this.logger.log(`[updateCustomRole] 更新角色: ${roleId}`);

    // 验证权限合法性
    if (updates.permissions) {
      this.validatePermissions(updates.permissions);
    }

    // 从角色 ID 提取 orgId 以验证角色存在
    const orgId = this.extractOrgIdFromRoleId(roleId);
    if (!orgId) {
      // 非自定义角色 ID 格式（如内置角色），无法更新
      return null;
    }

    // 确认角色存在
    const existingRoles = await this.store.listCustomRoles(orgId);
    if (!existingRoles.some((r) => r.id === roleId)) {
      return null;
    }

    // 构建更新 payload（仅传递变更字段，不传 updatedAt — Store 自行处理）
    const updatePayload: Partial<Omit<CustomRoleRecord, "id" | "orgId" | "createdAt">> = {};
    if (updates.name !== undefined) updatePayload.name = updates.name;
    if (updates.description !== undefined) updatePayload.description = updates.description;
    if (updates.permissions !== undefined) updatePayload.permissions = updates.permissions;
    if (updates.isDefault !== undefined) updatePayload.isDefault = updates.isDefault;

    const updated = await this.store.updateCustomRole(roleId, updatePayload);
    if (!updated) return null;

    return this.toCustomRole(updated);
  }

  /**
   * 删除自定义角色（软删除）
   * @param roleId 角色 ID
   */
  async deleteCustomRole(roleId: string): Promise<void> {
    this.logger.log(`[deleteCustomRole] 删除角色: ${roleId}`);

    // 不允许删除内置角色
    if (BUILT_IN_ROLES[roleId] !== undefined) {
      throw new Error("不能删除内置角色");
    }

    const orgId = this.extractOrgIdFromRoleId(roleId);
    if (!orgId) {
      throw new Error(`角色 ${roleId} 不存在`);
    }

    // 确认角色存在
    const existingRoles = await this.store.listCustomRoles(orgId);
    const role = existingRoles.find((r) => r.id === roleId);
    if (!role) {
      throw new Error(`角色 ${roleId} 不存在`);
    }

    await this.store.deleteCustomRole(roleId);

    // 追加审计日志
    await this.store.appendAuditLog({
      organizationId: orgId,
      actorType: "user",
      action: "custom_role.deleted",
      resourceType: "custom_role",
      resourceId: roleId,
      metadata: { roleName: role.name }
    });
  }

  /**
   * 列出组织的所有自定义角色
   * @param orgId 组织 ID
   */
  async listCustomRoles(orgId: string): Promise<CustomRole[]> {
    // 从 Store 加载自定义角色
    const stored = await this.store.listCustomRoles(orgId);
    const customRoles = stored.map((r) => this.toCustomRole(r));

    // 同时返回内置角色定义
    const builtInRoles: CustomRole[] = Object.entries(BUILT_IN_ROLES).map(([key, def]) => ({
      id: key,
      orgId,
      name: def.name,
      description: def.description,
      permissions: def.permissions,
      isDefault: true,
      createdAt: "",
      updatedAt: ""
    }));

    return [...builtInRoles, ...customRoles];
  }

  // ============================================================
  // 角色分配
  // ============================================================

  /**
   * 为用户分配自定义角色
   * @param userId 用户 ID
   * @param roleId 角色 ID
   */
  async assignRole(userId: string, roleId: string): Promise<void> {
    this.logger.log(`[assignRole] 为用户 ${userId} 分配角色 ${roleId}`);

    // 内置角色通过 OrganizationMember.role 管理，不可通过此方法分配
    if (BUILT_IN_ROLES[roleId] !== undefined) {
      throw new Error("不能通过此方法分配内置角色，请使用组织成员管理接口");
    }

    const orgId = this.extractOrgIdFromRoleId(roleId);
    if (!orgId) {
      throw new Error(`无效的角色 ID: ${roleId}`);
    }

    // 幂等性检查：已分配则直接返回
    const existingAssignments = await this.store.getRoleAssignments(userId);
    if (existingAssignments.some((a) => a.roleId === roleId)) {
      return;
    }

    const assignmentId = `ra_${userId}_${roleId}`;
    const assigned = await this.store.assignRole({
      id: assignmentId,
      orgId,
      userId,
      roleId,
      assignedBy: "system"
    });

    // 追加审计日志
    await this.store.appendAuditLog({
      organizationId: orgId,
      actorType: "system",
      action: "role.assigned",
      resourceType: "role_assignment",
      resourceId: assigned.id,
      metadata: { userId, roleId }
    });
  }

  /**
   * 撤销用户的角色分配
   * @param userId 用户 ID
   * @param roleId 角色 ID
   */
  async revokeRole(userId: string, roleId: string): Promise<void> {
    this.logger.log(`[revokeRole] 撤销用户 ${userId} 的角色 ${roleId}`);

    // 查找对应的分配记录
    const assignments = await this.store.getRoleAssignments(userId);
    const target = assignments.find((a) => a.roleId === roleId);
    if (!target) {
      return; // 未分配，无需撤销
    }

    await this.store.removeRoleAssignment(target.id);

    // 追加审计日志
    await this.store.appendAuditLog({
      organizationId: target.orgId,
      actorType: "system",
      action: "role.revoked",
      resourceType: "role_assignment",
      resourceId: target.id,
      metadata: { userId, roleId }
    });
  }

  // ============================================================
  // 权限检查
  // ============================================================

  /**
   * 检查用户是否拥有特定权限
   * 综合检查：内置角色权限 + 自定义角色权限
   * @param userId 用户 ID
   * @param orgId 组织 ID
   * @param permission 目标权限
   */
  async checkPermission(
    userId: string,
    orgId: string,
    permission: FineGrainedPermission
  ): Promise<boolean> {
    const effectivePermissions = await this.getUserPermissions(userId, orgId);
    return effectivePermissions.includes(permission);
  }

  /**
   * 获取用户的所有有效权限（内置角色 + 自定义角色 的并集）
   * @param userId 用户 ID
   * @param orgId 组织 ID
   */
  async getUserPermissions(userId: string, orgId: string): Promise<FineGrainedPermission[]> {
    const permissionSet = new Set<FineGrainedPermission>();

    // 1. 从内置角色中获取权限
    const member = await this.store.getOrganizationMember(orgId, userId);
    if (member) {
      const builtInRole = BUILT_IN_ROLES[member.role];
      if (builtInRole) {
        for (const perm of builtInRole.permissions) {
          permissionSet.add(perm);
        }
      }
    }

    // 2. 从自定义角色中获取权限（通过 Store）
    const [assignments, allOrgRoles] = await Promise.all([
      this.store.getRoleAssignments(userId),
      this.store.listCustomRoles(orgId)
    ]);

    const orgAssignments = assignments.filter((a) => a.orgId === orgId);
    for (const assignment of orgAssignments) {
      const role = allOrgRoles.find((r) => r.id === assignment.roleId);
      if (role) {
        const perms = role.permissions as FineGrainedPermission[];
        for (const perm of perms) {
          permissionSet.add(perm);
        }
      }
    }

    return [...permissionSet];
  }

  /**
   * 获取用户的角色列表（内置 + 自定义）
   * @param userId 用户 ID
   * @param orgId 组织 ID
   */
  async getUserRoles(userId: string, orgId: string): Promise<Array<{ roleId: string; roleName: string; source: "builtin" | "custom" }>> {
    const roles: Array<{ roleId: string; roleName: string; source: "builtin" | "custom" }> = [];

    // 内置角色
    const member = await this.store.getOrganizationMember(orgId, userId);
    if (member) {
      roles.push({
        roleId: member.role,
        roleName: BUILT_IN_ROLES[member.role]?.name ?? member.role,
        source: "builtin"
      });
    }

    // 自定义角色（通过 Store）
    const [assignments, allOrgRoles] = await Promise.all([
      this.store.getRoleAssignments(userId),
      this.store.listCustomRoles(orgId)
    ]);

    const orgAssignments = assignments.filter((a) => a.orgId === orgId);
    for (const assignment of orgAssignments) {
      const role = allOrgRoles.find((r) => r.id === assignment.roleId);
      if (role) {
        roles.push({
          roleId: role.id,
          roleName: role.name,
          source: "custom"
        });
      }
    }

    return roles;
  }

  // ============================================================
  // 权限工具方法
  // ============================================================

  /**
   * 获取所有可用的权限列表（供前端 UI 使用）
   */
  getAvailablePermissions(): FineGrainedPermission[] {
    return [...ALL_FINE_GRAINED_PERMISSIONS];
  }

  /**
   * 检查权限字符串是否合法
   */
  isValidPermission(permission: string): permission is FineGrainedPermission {
    return (ALL_FINE_GRAINED_PERMISSIONS as string[]).includes(permission);
  }

  // ============================================================
  // 私有方法
  // ============================================================

  /** 验证权限列表的合法性 */
  private validatePermissions(permissions: FineGrainedPermission[]): void {
    const invalidPermissions = permissions.filter((p) => !this.isValidPermission(p));
    if (invalidPermissions.length > 0) {
      throw new Error(`无效的权限: ${invalidPermissions.join(", ")}`);
    }
  }

  /** 将 Store 返回的 CustomRoleRecord 转换为服务层 CustomRole 类型 */
  private toCustomRole(record: CustomRoleRecord): CustomRole {
    return {
      id: record.id,
      orgId: record.orgId,
      name: record.name,
      description: record.description,
      permissions: record.permissions as FineGrainedPermission[],
      isDefault: record.isDefault,
      createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : String(record.createdAt),
      updatedAt: record.updatedAt instanceof Date ? record.updatedAt.toISOString() : String(record.updatedAt)
    };
  }

  /** 从自定义角色 ID 中提取 orgId（格式：role_<orgId>_<timestamp>） */
  private extractOrgIdFromRoleId(roleId: string): string | null {
    const match = roleId.match(/^role_(.+)_(\d+)$/);
    return match ? match[1] : null;
  }
}
