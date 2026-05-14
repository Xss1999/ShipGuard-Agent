import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { userIdFromRequest } from "./common/user-context";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { RequirePermission } from "./authz/rbac.guard";
import { RuleCandidateBatchScannerService } from "./rule-candidate-batch-scanner.service";

const VALID_SEVERITIES = new Set(["low", "medium", "high", "critical"]);
const VALID_RULE_TYPES = new Set([
  "path_based",
  "file_pattern",
  "migration",
  "test_requirement",
  "owner_requirement",
  "security_sensitive",
  "compatibility",
  "custom_natural_language"
]);

@Controller()
export class RulesController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly batchScanner: RuleCandidateBatchScannerService
  ) {}

  @Get("/api/v1/orgs/:orgId/rules")
  @RequirePermission("report:read")
  async list(@Param("orgId") orgId: string, @Req() request: Request): Promise<unknown> {
    const source = request.query.source as string | undefined;
    const rules = await this.store.listRulesByOrganization(orgId, source ? { source } : undefined);
    return apiOk(
      rules.map((rule) => this.toResponse(rule)),
      request
    );
  }

  @Get("/api/v1/orgs/:orgId/rules/candidates")
  @RequirePermission("report:read")
  async listCandidates(@Param("orgId") orgId: string, @Req() request: Request): Promise<unknown> {
    const rules = await this.store.listRulesByOrganization(orgId, { source: "auto_generated" });
    return apiOk(
      rules.map((rule) => this.toResponse(rule)),
      request
    );
  }

  @Post("/api/v1/orgs/:orgId/rules/candidates/scan")
  @RequirePermission("repo:rules")
  @HttpCode(200)
  async scanCandidates(@Param("orgId") orgId: string, @Req() request: Request): Promise<unknown> {
    const created = await this.batchScanner.scanOrganization(orgId);
    return apiOk({ candidates_created: created }, request);
  }

  @Post("/api/v1/orgs/:orgId/rules")
  @RequirePermission("repo:rules")
  async create(
    @Param("orgId") orgId: string,
    @Body() body: { name?: string; description?: string; content?: string; severity?: string; rule_type?: string; enabled?: boolean; scope?: Record<string, unknown> },
    @Req() request: Request
  ): Promise<unknown> {
    if (!body.name || !body.description || !body.content) {
      throw new BadRequestException("name, description, and content are required");
    }
    if (body.severity && !VALID_SEVERITIES.has(body.severity)) {
      throw new BadRequestException(`Invalid severity. Must be one of: ${[...VALID_SEVERITIES].join(", ")}`);
    }
    if (body.rule_type && !VALID_RULE_TYPES.has(body.rule_type)) {
      throw new BadRequestException(`Invalid rule_type. Must be one of: ${[...VALID_RULE_TYPES].join(", ")}`);
    }

    const userId = userIdFromRequest(request);
    const rule = await this.store.createRule({
      organizationId: orgId,
      name: body.name,
      description: body.description,
      content: body.content,
      severity: body.severity,
      ruleType: body.rule_type,
      enabled: body.enabled,
      scope: body.scope,
      createdBy: userId ?? undefined
    });

    return apiOk(this.toResponse(rule), request);
  }

  @Get("/api/v1/rules/:ruleId")
  async get(@Param("ruleId") ruleId: string, @Req() request: Request): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const rule = await this.store.getRule(ruleId);
    if (!rule) {
      throw new NotFoundException("Rule not found");
    }

    const member = await this.store.getOrganizationMember(rule.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    return apiOk(this.toResponse(rule), request);
  }

  @Patch("/api/v1/rules/:ruleId")
  async update(
    @Param("ruleId") ruleId: string,
    @Body() body: { name?: string; description?: string; content?: string; severity?: string; enabled?: boolean; scope?: Record<string, unknown> },
    @Req() request: Request
  ): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const existing = await this.store.getRule(ruleId);
    if (!existing) {
      throw new NotFoundException("Rule not found");
    }

    const member = await this.store.getOrganizationMember(existing.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    if (body.severity && !VALID_SEVERITIES.has(body.severity)) {
      throw new BadRequestException(`Invalid severity. Must be one of: ${[...VALID_SEVERITIES].join(", ")}`);
    }

    const rule = await this.store.updateRule({
      ruleId,
      name: body.name,
      description: body.description,
      content: body.content,
      severity: body.severity,
      enabled: body.enabled,
      scope: body.scope,
      updatedBy: userId ?? undefined
    });

    if (!rule) {
      throw new NotFoundException("Rule not found");
    }

    return apiOk(this.toResponse(rule), request);
  }

  @Post("/api/v1/rules/:ruleId/test")
  @HttpCode(200)
  async testRule(
    @Param("ruleId") ruleId: string,
    @Body() body: { diff?: string; file_paths?: string[] },
    @Req() request: Request
  ): Promise<unknown> {
    const userId = userIdFromRequest(request);
    if (!userId) throw new ForbiddenException("User identity required");

    const rule = await this.store.getRule(ruleId);
    if (!rule) {
      throw new NotFoundException("Rule not found");
    }

    const member = await this.store.getOrganizationMember(rule.organizationId, userId);
    if (!member) {
      throw new ForbiddenException("Not a member of this organization");
    }

    const filePaths = body.file_paths ?? [];
    const diff = body.diff ?? "";
    const matchedFiles: string[] = [];

    const scope = rule.scope ?? {};
    const pathPatterns = (scope as any).path_patterns as string[] | undefined;

    if (pathPatterns && pathPatterns.length > 0) {
      for (const filePath of filePaths) {
        for (const pattern of pathPatterns) {
          if (globMatch(pattern, filePath)) {
            matchedFiles.push(filePath);
            break;
          }
        }
      }
    }

    const keywordMatches = extractKeywordMatches(rule.latestContent, diff);

    return apiOk(
      {
        rule_id: rule.id,
        rule_name: rule.name,
        matched_files: matchedFiles,
        keyword_matches: keywordMatches,
        total_files_tested: filePaths.length,
        severity: rule.severity
      },
      request
    );
  }

  private toResponse(rule: any): Record<string, unknown> {
    return {
      id: rule.id,
      organization_id: rule.organizationId,
      name: rule.name,
      description: rule.description,
      rule_type: rule.ruleType,
      severity: rule.severity,
      enabled: rule.enabled,
      source: rule.source ?? "manual",
      auto_source: rule.autoSource ?? null,
      scope: rule.scope,
      current_version: rule.currentVersion,
      latest_content: rule.latestContent,
      created_by: rule.createdBy,
      updated_by: rule.updatedBy,
      created_at: rule.createdAt?.toISOString(),
      updated_at: rule.updatedAt?.toISOString()
    };
  }
}

function globMatch(pattern: string, filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    const next = pattern[i + 1];
    if (char === "*" && next === "*") {
      source += ".*";
      i++;
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += char.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`).test(normalized);
}

function extractKeywordMatches(content: string | null, diff: string): string[] {
  if (!content || !diff) return [];
  const keywords = content
    .split(/[\n,;]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 3 && line.length < 100);
  const matches: string[] = [];
  for (const keyword of keywords) {
    if (diff.toLowerCase().includes(keyword.toLowerCase())) {
      matches.push(keyword);
    }
  }
  return matches.slice(0, 10);
}
