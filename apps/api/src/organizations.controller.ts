import { Controller, Get, Inject, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { userIdFromRequest } from "./common/user-context";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller("/api/v1/organizations")
export class OrganizationsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get()
  async list(@Req() request: Request): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) {
      const organizations = await this.store.listOrganizations();
      return apiOk(
        organizations.map((organization) => ({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role: "admin"
        })),
        request
      );
    }

    const userOrgs = await this.store.listOrganizationsForUser(userId);
    return apiOk(
      userOrgs.map((entry) => ({
        id: entry.id,
        name: entry.name,
        slug: entry.slug,
        role: entry.role
      })),
      request
    );
  }
}

