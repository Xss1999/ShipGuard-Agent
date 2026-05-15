import { createHmac, timingSafeEqual } from "node:crypto";

export const SHIPGUARD_SESSION_COOKIE = "shipguard_session";

export interface ShipGuardSession {
  githubId: number;
  login: string;
  avatarUrl: string | null;
  expiresAt: string;
}

export function createSignedSession(
  session: ShipGuardSession,
  secret: string
): string {
  const payload = base64UrlEncode(JSON.stringify(session));
  const signature = sign(payload, secret);
  return `${payload}.${signature}`;
}

export function readSignedSession(
  value: string | undefined,
  secret: string,
  now: Date
): ShipGuardSession | null {
  if (!value || secret === "") {
    return null;
  }

  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) {
    return null;
  }
  if (!safeEqual(signature, sign(payload, secret))) {
    return null;
  }

  const parsed = parsePayload(payload);
  if (!parsed) {
    return null;
  }
  if (new Date(parsed.expiresAt).getTime() <= now.getTime()) {
    return null;
  }
  return parsed;
}

export function sessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.trim() !== "") {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    console.warn("[ShipGuard] WARNING: SESSION_SECRET not set. Sessions will not work.");
    return "";
  }
  return "test_session_secret";
}

function parsePayload(payload: string): ShipGuardSession | null {
  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as Record<string, unknown>;
    if (
      typeof parsed.githubId !== "number" ||
      typeof parsed.login !== "string" ||
      (parsed.avatarUrl !== null && typeof parsed.avatarUrl !== "string") ||
      typeof parsed.expiresAt !== "string"
    ) {
      return null;
    }
    return {
      githubId: parsed.githubId,
      login: parsed.login,
      avatarUrl: parsed.avatarUrl,
      expiresAt: parsed.expiresAt
    };
  } catch {
    return null;
  }
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}
