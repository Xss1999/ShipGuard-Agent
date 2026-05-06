import { Controller, Get, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";

@Controller()
export class HealthController {
  @Get("/healthz")
  getHealth(@Req() request: Request): unknown {
    return apiOk(
      {
        status: "ok",
        service: "shipguard_api"
      },
      request
    );
  }
}
