import { Request } from "express";
import { requestIdFromRequest } from "./request-id";

export function apiOk<T>(data: T, request: Request): {
  data: T;
  meta: { request_id: string };
} {
  return {
    data,
    meta: {
      request_id: requestIdFromRequest(request)
    }
  };
}

