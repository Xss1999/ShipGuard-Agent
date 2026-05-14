import { Injectable, Logger, Inject } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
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

@Injectable()
export class CustomRbacService {
  private readonly logger = new Logger(CustomRbacService.name);

  // 内存存储（占位，生产环境应使用数据库）
  private customRoles = new Map<string, CustomRole>();
  private roleAssignments = new Map<string, string[]>(); // userId -> roleId[]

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
    const existingRoles = await this.listCustomRoles(orgId);
    if (existingRoles.some((r) => r.name === request.name)) {
      throw new Error(`角色名称 "${request.name}" 已存在`);
    }

    const now = new Date().toISOString();
    const role: CustomRole = {
      id: `role_${orgId}_${Date.now()}`,
      orgId,
      name: request.name,
      description: request.description,
      permissions: request.permissions,
      isDefault: request.isDefault ?? false,
      createdAt: now,
      updatedAt: now
    };

    // 存储角色（占位：使用内存 Map）
    this.customRoles.set(role.id, role);

    // TODO: 调用 store.createCustomRole(role)
    // await this.store.createCustomRole(role);

    // TODO: 追加审计日志
    // await this.store.appendAuditLog({
    //   organizationId: orgId,
    //   actorType: "user",
    //   action: "custom_role.created",
    //   resourceType: "custom_role",
    //   resourceId: role.id,
    //   metadata: { roleName: role.name, permissions: role.permissions }
    // });

    return role;
  }

  /**
   * 更新自定义角色
   * @param roleId 角色 ID
   * @param updates 更新内容
   */
  async updateCustomRole(roleId: string, updates: UpdateCustomRoleRequest): Promise<CustomRole | null> {
    this.logger.log(`[updateCustomRole] 更新角色: ${roleId}`);

    const role = this.customRoles.get(roleId);
    if (!role) {
      // TODO: 从 store 加载
      // const role = await this.store.getCustomRole(roleId);
      return null;
    }

    // 验证权限合法性
    if (updates.permissions) {
      this.validatePermissions(updates.permissions);
    }

    // 更新字段
    const updated: CustomRole = {
      ...role,
      name: updates.name ?? role.name,
      description: updates.description ?? role.description,
      permissions: updates.permissions ?? role.permissions,
      isDefault: updates.isDefault ?? role.isDefault,
      updatedAt: new Date().toISOString()
    };

    this.customRoles.set(roleId, updated);

    // TODO: 调用 store.updateCustomRole(roleId, updates)
    // await this.store.updateCustomRole(roleId, updates);

    return updated;
  }

  /**
   * 删除自定义角色（软删除）
   * @param roleId 角色 ID
   */
  async deleteCustomRole(roleId: string): Promise<void> {
    this.logger.log(`[deleteCustomRole] 删除角色: ${roleId}`);

    const role = this.customRoles.get(roleId);
    if (!role) {
      throw new Error(`角色 ${roleId} 不存在`);
    }

    // 不允许删除内置角色
    if (BUILT_IN_ROLES[roleId] !== undefined) {
      throw new Error("不能删除内置角色");
    }

    this.customRoles.delete(roleId);

    // TODO: 调用 store.deleteCustomRole(roleId)（软删除）
    // await this.store.deleteCustomRole(roleId);

    // TODO: 追加审计日志
    // await this.store.appendAuditLog({ ... });
  }

  /**
   * 列出组织的所有自定义角色
   * @param orgId 组织 ID
   */
  async listCustomRoles(orgId: string): Promise<CustomRole[]> {
    // TODO: 调用 store.listCustomRoles(orgId)
    // return this.store.listCustomRoles(orgId);

    const roles: CustomRole[] = [];
    this.customRoles.forEach((role) => {
      if (role.orgId === orgId) {
        roles.push(role);
      }
    });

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

    return [...builtInRoles, ...roles];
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

    const existingAssignments = this.roleAssignments.get(userId) ?? [];
    if (existingAssignments.includes(roleId)) {
      return;
    }

    existingAssignments.push(roleId);
    this.roleAssignments.set(userId, existingAssignments);

    // TODO: 调用 store.assignRole(userId, roleId)
    // await this.store.assignRole(userId, roleId);

    // TODO: 追加审计日志
    // await this.store.appendAuditLog({ ... });
  }

  /**
   * 撤销用户的角色分配
   * @param userId 用户 ID
   * @param roleId 角色 ID
   */
  async revokeRole(userId: string, roleId: string): Promise<void> {
    this.logger.log(`[revokeRole] 撤销用户 ${userId} 的角色 ${roleId}`);

    const existingAssignments = this.roleAssignments.get(userId) ?? [];
    const filtered = existingAssignments.filter((r) => r !== roleId);
    this.roleAssignments.set(userId, filtered);

    // TODO: 调用 store.revokeRole(userId, roleId)
    // await this.store.revokeRole(userId, roleId);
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

    // 2. 从自定义角色中获取权限
    const assignedRoleIds = this.roleAssignments.get(userId) ?? [];
    for (const roleId of assignedRoleIds) {
      const role = this.customRoles.get(roleId);
      if (role) {
        for (const perm of role.permissions) {
          permissionSet.add(perm);
        }
      }
    }

    // TODO: 从 store 加载自定义角色分配
    // const customAssignments = await this.store.getUserRoleAssignments(userId, orgId);
    // for (const assignment of customAssignments) {
    //   const role = await this.store.getCustomRole(assignment.roleId);
    //   if (role) {
    //     role.permissions.forEach(p => permissionSet.add(p));
    //   }
    // }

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

    // 自定义角色
    const assignedRoleIds = this.roleAssignments.get(userId) ?? [];
    for (const roleId of assignedRoleIds) {
      const role = this.customRoles.get(roleId);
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
}
