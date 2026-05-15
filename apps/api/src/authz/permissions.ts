export type OrgRole = "owner" | "admin" | "maintainer" | "reviewer" | "viewer";

export type Permission =
  | "org:manage"
  | "org:members"
  | "repo:manage"
  | "repo:rules"
  | "repo:read"
  | "repo:write"
  | "report:read"
  | "report:write"
  | "report:feedback"
  | "agent:read"
  | "agent:create"
  | "agent:approve"
  | "agent:reject"
  | "ops:read"
  | "member:invite"
  | "member:remove"
  | "member:role"
  | "audit:read"
  | "compliance:read"
  | "llm:manage"
  | "llm:read"
  | "org:read"
  | "rbac:manage"
  | "rbac:read"
  | "sso:manage"
  | "sso:read"
  | "autopilot:read"
  | "autopilot:manage";

const ALL_PERMISSIONS: Permission[] = [
  "org:manage",
  "org:members",
  "repo:manage",
  "repo:rules",
  "repo:read",
  "repo:write",
  "report:read",
  "report:write",
  "report:feedback",
  "agent:read",
  "agent:create",
  "agent:approve",
  "agent:reject",
  "ops:read",
  "member:invite",
  "member:remove",
  "member:role",
  "audit:read",
  "compliance:read",
  "llm:manage",
  "llm:read",
  "org:read",
  "rbac:manage",
  "rbac:read",
  "sso:manage",
  "sso:read",
  "autopilot:read",
  "autopilot:manage"
];

const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: [
    "org:members",
    "repo:manage",
    "repo:rules",
    "repo:read",
    "repo:write",
    "report:read",
    "report:write",
    "report:feedback",
    "agent:read",
    "agent:create",
    "agent:approve",
    "agent:reject",
    "ops:read",
    "member:invite",
    "member:remove",
    "member:role",
    "autopilot:read",
    "autopilot:manage"
  ],
  maintainer: [
    "repo:rules",
    "repo:read",
    "repo:write",
    "report:read",
    "report:write",
    "report:feedback",
    "agent:read",
    "agent:create",
    "agent:approve",
    "agent:reject",
    "autopilot:read",
    "autopilot:manage"
  ],
  reviewer: [
    "repo:read",
    "report:read",
    "report:write",
    "report:feedback",
    "agent:read",
    "agent:approve",
    "agent:reject"
  ],
  viewer: ["report:read"]
};

const VALID_ROLES = new Set<string>(Object.keys(ROLE_PERMISSIONS));

export function isValidRole(role: string): role is OrgRole {
  return VALID_ROLES.has(role);
}

export function hasPermission(role: string, permission: Permission): boolean {
  const permissions = ROLE_PERMISSIONS[role as OrgRole];
  if (!permissions) return false;
  return permissions.includes(permission);
}

export const ORG_ROLES: OrgRole[] = ["owner", "admin", "maintainer", "reviewer", "viewer"];
