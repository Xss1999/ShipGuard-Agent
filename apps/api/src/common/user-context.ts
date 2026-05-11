import { Request } from "express";

const USER_ID_HEADER = "x-shipguard-user-id";

export function userIdFromRequest(request: Request): string | null {
  const value = request.headers[USER_ID_HEADER];
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return null;
}

export function setUserIdOnRequest(request: Request, userId: string): void {
  (request as any).__shipguardUserId = userId;
}

export function getResolvedUserId(request: Request): string | null {
  return (request as any).__shipguardUserId ?? null;
}

export function setResolvedRole(request: Request, role: string): void {
  (request as any).__shipguardRole = role;
}

export function getResolvedRole(request: Request): string | null {
  return (request as any).__shipguardRole ?? null;
}

export function setResolvedOrgId(request: Request, orgId: string): void {
  (request as any).__shipguardOrgId = orgId;
}

export function getResolvedOrgId(request: Request): string | null {
  return (request as any).__shipguardOrgId ?? null;
}
