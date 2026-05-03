import { randomUUID } from "node:crypto";
import { Request } from "express";

const REQUEST_ID_HEADER = "x-request-id";

export function requestIdFromRequest(request: Request): string {
  const existing = request.headers[REQUEST_ID_HEADER];
  if (typeof existing === "string" && existing.length > 0) {
    return existing;
  }

  const generated = randomUUID();
  request.headers[REQUEST_ID_HEADER] = generated;
  return generated;
}

