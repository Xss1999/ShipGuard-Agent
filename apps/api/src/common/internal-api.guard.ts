import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { Request } from "express";

export const SHIPGUARD_INTERNAL_API_TOKEN = Symbol(
  "SHIPGUARD_INTERNAL_API_TOKEN"
);

@Injectable()
export class InternalApiGuard implements CanActivate {
  constructor(
    @Inject(SHIPGUARD_INTERNAL_API_TOKEN) private readonly expectedToken: string
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.path.startsWith("/api/v1/")) {
      return true;
    }

    if (
      !isValidInternalApiToken(
        request.header("x-shipguard-internal-token"),
        this.expectedToken
      )
    ) {
      throw new UnauthorizedException("Invalid internal API token");
    }

    return true;
  }
}

export function getConfiguredInternalApiToken(
  nodeEnv: string | undefined,
  configuredToken: string | undefined
): string {
  if (configuredToken && configuredToken.trim() !== "") {
    return configuredToken;
  }
  if (nodeEnv === "production") {
    console.warn("[ShipGuard] WARNING: SHIPGUARD_INTERNAL_API_TOKEN not set. All API requests will be rejected.");
    return "";
  }
  return "test_internal_token";
}

export function isValidInternalApiToken(
  providedToken: string | undefined,
  expectedToken: string
): boolean {
  if (!providedToken || expectedToken === "") {
    return false;
  }
  const provided = Buffer.from(providedToken);
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
