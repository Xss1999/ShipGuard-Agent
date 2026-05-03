import { Controller, Get, Inject, Param, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller("/api/v1/orgs/:orgId/repositories")
export class RepositoriesController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get()
  async list(
    @Param("orgId") organizationId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const repositories = await this.store.listRepositoriesByOrganization(
      organizationId
    );

    return apiOk(
      repositories.map((repository) => ({
        id: repository.id,
        provider: repository.provider,
        owner: repository.owner,
        name: repository.name,
        full_name: repository.fullName,
        default_branch: repository.defaultBranch,
        is_active: repository.isActive,
        last_indexed_at: null
      })),
      request
    );
  }
}

