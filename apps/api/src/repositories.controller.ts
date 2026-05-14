import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Query,
  Req
} from "@nestjs/common";
import { RequirePermission } from "./authz/rbac.guard";
import {
  normalizeRepositorySettings,
  templateRulesForSettings
} from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller()
export class RepositoriesController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get("/api/v1/orgs/:orgId/repositories")
  @RequirePermission("repo:read")
  async list(
    @Param("orgId") organizationId: string,
    @Query() query: { cursor?: string; limit?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
    const result = await this.store.listRepositoriesByOrganization(
      organizationId,
      { cursor: query.cursor, limit }
    );

    return apiOk(
      {
        items: result.items.map((repository) => ({
          id: repository.id,
          provider: repository.provider,
          owner: repository.owner,
          name: repository.name,
          full_name: repository.fullName,
          default_branch: repository.defaultBranch,
          is_active: repository.isActive,
          last_indexed_at: null
        })),
        next_cursor: result.next_cursor,
        has_more: result.has_more
      },
      request
    );
  }

  @Get("/api/v1/repositories/:repoId/settings")
  @RequirePermission("repo:read")
  async getSettings(
    @Param("repoId") repositoryId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const repository = await this.store.getRepository(repositoryId);
    if (!repository) {
      throw new NotFoundException("Repository not found");
    }
    return apiOk(normalizeRepositorySettings(repository.settings ?? {}), request);
  }

  @Patch("/api/v1/repositories/:repoId/settings")
  @RequirePermission("repo:write")
  async updateSettings(
    @Param("repoId") repositoryId: string,
    @Body() body: unknown,
    @Req() request: Request
  ): Promise<unknown> {
    const repository = await this.store.getRepository(repositoryId);
    if (!repository) {
      throw new NotFoundException("Repository not found");
    }

    const merged = {
      ...(repository.settings ?? {}),
      ...(typeof body === "object" && body !== null ? body : {})
    };
    let settings;
    try {
      settings = normalizeRepositorySettings(merged);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid settings";
      throw new BadRequestException(message);
    }

    const updated = await this.store.updateRepositorySettings(
      repositoryId,
      settings
    );
    if (!updated) {
      throw new NotFoundException("Repository not found");
    }

    await this.store.appendAuditLog({
      organizationId: updated.organizationId,
      actorType: "internal",
      action: "repository_settings_updated",
      resourceType: "repository",
      resourceId: updated.id,
      metadata: {
        ruleset_version: settings.ruleset_version,
        enabled_template_rules: settings.enabled_template_rules,
        risk_paths_count: settings.risk_paths.length
      }
    });

    return apiOk(settings, request);
  }

  @Get("/api/v1/repositories/:repoId/rules")
  @RequirePermission("repo:read")
  async listRules(
    @Param("repoId") repositoryId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const repository = await this.store.getRepository(repositoryId);
    if (!repository) {
      throw new NotFoundException("Repository not found");
    }
    const settings = normalizeRepositorySettings(repository.settings ?? {});
    return apiOk(templateRulesForSettings(settings), request);
  }
}

