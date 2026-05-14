import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { userIdFromRequest } from "./common/user-context";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

const VALID_MEMORY_TYPES = new Set([
  "rule",
  "risk_path",
  "owner_mapping",
  "review_preference",
  "module_note",
  "test_preference"
]);

const VALID_STATUSES = new Set(["active", "disabled", "archived", "candidate"]);

@Controller()
export class TeamMemoryController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get("/api/v1/orgs/:orgId/memories")
  @RequirePermission("report:read")
  async list(
    @Param("orgId") orgId: string,
    @Query("memory_type") memoryType?: string,
    @Query("status") status?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const filters: { memoryType?: string; status?: string } = {};
    if (memoryType) filters.memoryType = memoryType;
    if (status) filters.status = status;
    const memories = await this.store.listTeamMemoriesByOrganization(orgId, filters);
    return apiOk(
      memories.map((m) => this.toResponse(m)),
      request!
    );
  }

  @Post("/api/v1/orgs/:orgId/memories")
  @RequirePermission("repo:rules")
  async create(
    @Param("orgId") orgId: string,
    @Body() body: { memory_type?: string; content?: string; scope?: string; repo_id?: string },
    @Req() request: Request
  ): Promise<unknown> {
    if (!body.memory_type || !body.content) {
      throw new NotFoundException("memory_type and content are required");
    }
    if (!VALID_MEMORY_TYPES.has(body.memory_type)) {
      throw new NotFoundException(`Invalid memory_type. Must be one of: ${[...VALID_MEMORY_TYPES].join(", ")}`);
    }

    const userId = userIdFromRequest(request);
    const memory = await this.store.createTeamMemory({
      organizationId: orgId,
      memoryType: body.memory_type,
      content: body.content,
      scope: body.scope,
      repoId: body.repo_id,
      createdBy: userId ?? undefined
    });

    return apiOk(this.toResponse(memory), request);
  }

  @Get("/api/v1/memories/:memoryId")
  async get(@Param("memoryId") memoryId: string, @Req() request: Request): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const memory = await this.store.getTeamMemory(memoryId);
    if (!memory) {
      throw new NotFoundException("Memory not found");
    }

    const member = await this.store.getOrganizationMember(memory.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    return apiOk(this.toResponse(memory), request);
  }

  @Patch("/api/v1/memories/:memoryId")
  async update(
    @Param("memoryId") memoryId: string,
    @Body() body: { content?: string; status?: string; confidence?: number },
    @Req() request: Request
  ): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const existing = await this.store.getTeamMemory(memoryId);
    if (!existing) {
      throw new NotFoundException("Memory not found");
    }

    const member = await this.store.getOrganizationMember(existing.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    if (body.status && !VALID_STATUSES.has(body.status)) {
      throw new NotFoundException(`Invalid status. Must be one of: ${[...VALID_STATUSES].join(", ")}`);
    }

    const memory = await this.store.updateTeamMemory({
      memoryId,
      content: body.content,
      status: body.status,
      confidence: body.confidence,
      updatedBy: userId ?? undefined
    });

    if (!memory) {
      throw new NotFoundException("Memory not found");
    }

    return apiOk(this.toResponse(memory), request);
  }

  @Patch("/api/v1/memories/:memoryId/confirm")
  async confirm(
    @Param("memoryId") memoryId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const existing = await this.store.getTeamMemory(memoryId);
    if (!existing) {
      throw new NotFoundException("Memory not found");
    }

    const member = await this.store.getOrganizationMember(existing.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    if (existing.status !== "candidate") {
      throw new BadRequestException(`Memory status must be "candidate" to confirm, current status: "${existing.status}"`);
    }

    const memory = await this.store.updateTeamMemory({
      memoryId,
      status: "active",
      updatedBy: userId
    });

    if (!memory) {
      throw new NotFoundException("Memory not found");
    }

    return apiOk(this.toResponse(memory), request);
  }

  private toResponse(memory: any): Record<string, unknown> {
    return {
      id: memory.id,
      organization_id: memory.organizationId,
      repo_id: memory.repoId,
      scope: memory.scope,
      memory_type: memory.memoryType,
      content: memory.content,
      source: memory.source,
      confidence: memory.confidence,
      status: memory.status,
      current_version: memory.currentVersion,
      created_by: memory.createdBy,
      updated_by: memory.updatedBy,
      created_at: memory.createdAt?.toISOString(),
      updated_at: memory.updatedAt?.toISOString()
    };
  }
}
