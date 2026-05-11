export type OrgRole = "owner" | "admin" | "maintainer" | "reviewer" | "viewer";

export type Permission =
  | "org:manage"
  | "org:members"
  | "repo:manage"
  | "repo:rules"
  | "report:read"
  | "report:feedback"
  | "agent:approve"
  | "agent:reject"
  | "ops:read"
  | "member:invite"
  | "member:remove"
  | "member:role";

const ALL_PERMISSIONS: Permission[] = [
  "org:manage",
  "org:members",
  "repo:manage",
  "repo:rules",
  "report:read",
  "report:feedback",
  "agent:approve",
  "agent:reject",
  "ops:read",
  "member:invite",
  "member:remove",
  "member:role"
];

const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: [
    "org:members",
    "repo:manage",
    "repo:rules",
    "report:read",
    "report:feedback",
    "agent:approve",
    "agent:reject",
    "ops:read",
    "member:invite",
    "member:remove",
    "member:role"
  ],
  maintainer: [
    "repo:rules",
    "report:read",
    "report:feedback",
    "agent:approve",
    "agent:reject"
  ],
  reviewer: ["report:read", "report:feedback", "agent:approve", "agent:reject"],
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
