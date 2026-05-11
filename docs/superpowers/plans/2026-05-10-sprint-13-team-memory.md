# Sprint 13: Team Memory v1 + Finding Feedback 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 添加 `team_memory` Prisma 模型、Finding-level Feedback API、以及 Worker 侧将 Team Memory 注入分析流程，完成 P1 验收标准中的 Team Memory v1 和 Feedback Loop。

**Architecture:** Team Memory 是组织级结构化知识条目（`TeamMemory` Prisma model），支持多种 `memory_type`（`rule`, `risk_path`, `owner_mapping`, `review_preference` 等）。Worker 在分析 PR 时加载相关 active memory 并注入 Evidence Pack。Finding-level Feedback 允许对单个 finding 打标签（`useful`, `false_positive` 等），存入新的 `FindingFeedback` 表。这两个功能共享同一套 store/controller 测试模式。

**Tech Stack:** Prisma 7.8, NestJS 11, node:test, TypeScript 5.8

---

## 文件结构

| 操作 | 文件 | 职责 |
|------|------|------|
| 修改 | `prisma/schema.prisma` | 添加 `TeamMemory` + `TeamMemoryVersion` + `FindingFeedback` 模型 |
| 修改 | `packages/shared/src/index.ts` | 添加 `FindingFeedbackDto`, `FindingFeedbackLabel` 类型, `team_memories` 字段到 `EvidencePackDto` |
| 修改 | `apps/api/src/persistence/shipguard-store.port.ts` | 添加 TeamMemory + FindingFeedback 接口和 store 方法签名 |
| 修改 | `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` | 实现 TeamMemory + FindingFeedback 数据库操作 |
| 修改 | `apps/api/src/testing/in-memory-shipguard-store.ts` | 实现 TeamMemory + FindingFeedback 内存存储 |
| 创建 | `apps/api/src/team-memory.controller.ts` | Team Memory CRUD API（list/create/get/update） |
| 创建 | `apps/api/src/finding-feedback.controller.ts` | Finding Feedback API（POST + GET） |
| 修改 | `apps/api/src/app.module.ts` | 注册新 Controller |
| 修改 | `apps/worker/src/persistence/worker-store.port.ts` | 添加 `listActiveTeamMemories()` 方法 |
| 修改 | `apps/worker/src/persistence/prisma-worker-store.ts` | 实现 `listActiveTeamMemories()` |
| 修改 | `apps/worker/src/testing/in-memory-worker-store.ts` | 实现 `listActiveTeamMemories()` |
| 修改 | `apps/worker/src/analysis/evidence-pack.ts` | `buildEvidencePackV1` 接受 `teamMemories` 参数 |
| 修改 | `apps/worker/src/analysis/llm-analysis-engine.ts` | 传递 `teamMemories` 到 evidence pack |
| 修改 | `apps/worker/src/analysis/analysis-job-processor.ts` | 加载 Team Memory 并传递 |
| 修改 | `apps/api/src/app.e2e.spec.ts` | 添加 Team Memory + Finding Feedback E2E 测试 |

---

### Task 1: Prisma Schema — 添加 `TeamMemory`, `TeamMemoryVersion`, `FindingFeedback` 模型

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: 在 `Organization` 模型中添加 relations**

在 `Organization` 的 fields 末尾、`@@map` 前添加:

```prisma
  memories          TeamMemory[]
  findingFeedbacks  FindingFeedback[]
```

- [ ] **Step 2: 添加 `TeamMemory` 模型**

在 `AuditLog` 模型后面添加:

```prisma
model TeamMemory {
  id             String   @id
  organizationId String   @map("organization_id")
  repoId         String?  @map("repo_id")
  scope          String   @default("organization")
  memoryType     String   @map("memory_type")
  content        String
  source         String   @default("manual")
  confidence     Float    @default(1.0)
  status         String   @default("active")
  currentVersion Int      @default(1) @map("current_version")
  createdBy      String?  @map("created_by")
  updatedBy      String?  @map("updated_by")
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization Organization       @relation(fields: [organizationId], references: [id])
  versions     TeamMemoryVersion[]

  @@index([organizationId])
  @@index([organizationId, status])
  @@index([organizationId, memoryType])
  @@map("team_memories")
}

model TeamMemoryVersion {
  id         String   @id
  memoryId   String   @map("memory_id")
  version    Int
  content    String
  createdAt  DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  memory TeamMemory @relation(fields: [memoryId], references: [id])

  @@unique([memoryId, version])
  @@index([memoryId])
  @@map("team_memory_versions")
}

model FindingFeedback {
  id             String   @id
  organizationId String   @map("organization_id")
  reportId       String   @map("report_id")
  findingIndex   Int      @map("finding_index")
  findingTitle   String   @map("finding_title")
  feedback       String
  githubLogin    String   @map("github_login")
  comment        String?
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])

  @@index([organizationId])
  @@index([reportId])
  @@map("finding_feedbacks")
}
```

- [ ] **Step 3: 验证 schema 编译**

Run: `$env:DATABASE_URL = "postgresql://dummy:dummy@localhost:5432/dummy"; pnpm run typecheck`
Expected: PASS（Prisma schema 合法，typecheck 通过）

---

### Task 2: Shared Types — 添加 Finding Feedback 和 Team Memory DTO

**Files:**
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: 添加 Finding Feedback 类型**

在 `AnalysisFindingDto` 接口前面添加:

```typescript
export const FINDING_FEEDBACK_LABELS = [
  "useful",
  "not_useful",
  "false_positive",
  "missed_issue",
  "accepted_recommendation",
  "dismissed_recommendation",
  "needs_more_context"
] as const;

export type FindingFeedbackLabel = (typeof FINDING_FEEDBACK_LABELS)[number];

export interface FindingFeedbackDto {
  id: string;
  report_id: string;
  finding_index: number;
  finding_title: string;
  feedback: FindingFeedbackLabel;
  github_login: string;
  comment: string | null;
  created_at: string;
}

export interface FindingFeedbackSummaryDto {
  total: number;
  by_feedback: Record<string, number>;
}
```

- [ ] **Step 2: 添加 `team_memories` 字段到 `EvidencePackDto`**

在 `EvidencePackDto.custom_rules` 后面添加:

```typescript
  team_memories?: {
    id: string;
    memory_type: string;
    scope: string;
    content: string;
    confidence: number;
  }[];
```

- [ ] **Step 3: 验证 shared 编译**

Run: `$env:DATABASE_URL = "postgresql://dummy:dummy@localhost:5432/dummy"; pnpm --filter @shipguard/shared build`
Expected: PASS

---

### Task 3: Store Port — 添加 TeamMemory + FindingFeedback 接口

**Files:**
- Modify: `apps/api/src/persistence/shipguard-store.port.ts`

- [ ] **Step 1: 添加 TeamMemory 相关类型**

在 `UpdateRuleInput` 接口后面添加:

```typescript
export interface TeamMemoryRecord {
  id: string;
  organizationId: string;
  repoId: string | null;
  scope: string;
  memoryType: string;
  content: string;
  source: string;
  confidence: number;
  status: string;
  currentVersion: number;
  createdBy: string | null;
  updatedBy: string | null;
  latestContent: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TeamMemoryVersionRecord {
  id: string;
  memoryId: string;
  version: number;
  content: string;
  createdAt: Date;
}

export interface CreateTeamMemoryInput {
  organizationId: string;
  repoId?: string | null;
  scope?: string;
  memoryType: string;
  content: string;
  source?: string;
  confidence?: number;
  createdBy?: string;
}

export interface UpdateTeamMemoryInput {
  memoryId: string;
  content?: string;
  status?: string;
  confidence?: number;
  updatedBy?: string;
}

export interface FindingFeedbackRecord {
  id: string;
  organizationId: string;
  reportId: string;
  findingIndex: number;
  findingTitle: string;
  feedback: string;
  githubLogin: string;
  comment: string | null;
  createdAt: Date;
}
```

- [ ] **Step 2: 添加 store 方法签名到 `ShipGuardStore` 接口**

在 `appendRuleVersion` 后面添加:

```typescript
  createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord>;
  getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null>;
  listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]>;
  updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null>;
  appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord>;
  getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null>;
  createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord>;
  listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]>;
  getFindingFeedbackSummary(reportId: string): Promise<import("@shipguard/shared").FindingFeedbackSummaryDto>;
```

---

### Task 4: Prisma Store — 实现 TeamMemory + FindingFeedback

**Files:**
- Modify: `apps/api/src/persistence/prisma/prisma-shipguard-store.ts`

- [ ] **Step 1: 添加 import**

在文件顶部的 import 区域添加 `FindingFeedbackSummaryDto`:

```typescript
import type { FindingFeedbackSummaryDto } from "@shipguard/shared";
```

以及从 port 文件导入新类型:

```typescript
  TeamMemoryRecord,
  TeamMemoryVersionRecord,
  CreateTeamMemoryInput,
  UpdateTeamMemoryInput,
  FindingFeedbackRecord
```

- [ ] **Step 2: 添加 toTeamMemoryRecord 辅助函数**

在文件底部的辅助函数区域添加:

```typescript
function toTeamMemoryRecord(row: any, latestContent: string | null): TeamMemoryRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repoId: row.repoId,
    scope: row.scope,
    memoryType: row.memoryType,
    content: row.content,
    source: row.source,
    confidence: row.confidence,
    status: row.status,
    currentVersion: row.currentVersion,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    latestContent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toTeamMemoryVersionRecord(row: any): TeamMemoryVersionRecord {
  return {
    id: row.id,
    memoryId: row.memoryId,
    version: row.version,
    content: row.content,
    createdAt: row.createdAt
  };
}

function toFindingFeedbackRecord(row: any): FindingFeedbackRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    reportId: row.reportId,
    findingIndex: row.findingIndex,
    findingTitle: row.findingTitle,
    feedback: row.feedback,
    githubLogin: row.githubLogin,
    comment: row.comment,
    createdAt: row.createdAt
  };
}
```

- [ ] **Step 3: 实现 TeamMemory 方法**

参考 `createRule`/`updateRule` 的模式，实现以下方法。所有 Prisma 查询使用 `as any` 类型断言（因为 Prisma Client 未在开发时生成）:

```typescript
  async createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord> {
    const id = stableId("tmem", `${input.organizationId}_${Date.now()}`);
    const row = await (this.prisma as any).teamMemory.create({
      data: {
        id,
        organizationId: input.organizationId,
        repoId: input.repoId ?? null,
        scope: input.scope ?? "organization",
        memoryType: input.memoryType,
        content: input.content,
        source: input.source ?? "manual",
        confidence: input.confidence ?? 1.0,
        status: "active",
        currentVersion: 1,
        createdBy: input.createdBy ?? null,
        updatedBy: null
      }
    });
    await (this.prisma as any).teamMemoryVersion.create({
      data: {
        id: stableId("tmemv", `${id}_v1`),
        memoryId: id,
        version: 1,
        content: input.content
      }
    });
    return toTeamMemoryRecord(row, input.content);
  }

  async getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null> {
    const row = await (this.prisma as any).teamMemory.findUnique({ where: { id: memoryId } });
    if (!row) return null;
    const latestVersion = await this.getLatestTeamMemoryVersion(memoryId);
    return toTeamMemoryRecord(row, latestVersion?.content ?? null);
  }

  async listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]> {
    const where: any = { organizationId };
    if (filters?.memoryType) where.memoryType = filters.memoryType;
    if (filters?.status) where.status = filters.status;
    const rows = await (this.prisma as any).teamMemory.findMany({ where, orderBy: { createdAt: "desc" } });
    return rows.map((row: any) => toTeamMemoryRecord(row, row.content));
  }

  async updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null> {
    const existing = await (this.prisma as any).teamMemory.findUnique({ where: { id: input.memoryId } });
    if (!existing) return null;

    const data: any = { updatedBy: input.updatedBy ?? null };
    if (input.status !== undefined) data.status = input.status;
    if (input.confidence !== undefined) data.confidence = input.confidence;

    if (input.content !== undefined && input.content !== existing.content) {
      data.content = input.content;
      data.currentVersion = existing.currentVersion + 1;
      await (this.prisma as any).teamMemoryVersion.create({
        data: {
          id: stableId("tmemv", `${input.memoryId}_v${data.currentVersion}`),
          memoryId: input.memoryId,
          version: data.currentVersion,
          content: input.content
        }
      });
    }

    const row = await (this.prisma as any).teamMemory.update({
      where: { id: input.memoryId },
      data
    });
    const latestVersion = await this.getLatestTeamMemoryVersion(input.memoryId);
    return toTeamMemoryRecord(row, latestVersion?.content ?? null);
  }

  async getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null> {
    const row = await (this.prisma as any).teamMemoryVersion.findFirst({
      where: { memoryId },
      orderBy: { version: "desc" }
    });
    return row ? toTeamMemoryVersionRecord(row) : null;
  }

  async appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord> {
    const row = await (this.prisma as any).teamMemoryVersion.create({
      data: {
        id: stableId("tmemv", `${input.memoryId}_v${input.version}`),
        memoryId: input.memoryId,
        version: input.version,
        content: input.content
      }
    });
    return toTeamMemoryVersionRecord(row);
  }
```

- [ ] **Step 4: 实现 FindingFeedback 方法**

```typescript
  async createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord> {
    const report = await (this.prisma as any).analysisReport.findUnique({ where: { id: input.reportId } });
    if (!report) throw new Error("Report not found");

    const id = stableId("ffb", `${input.reportId}_${input.findingIndex}_${Date.now()}`);
    const row = await (this.prisma as any).findingFeedback.create({
      data: {
        id,
        organizationId: report.organizationId,
        reportId: input.reportId,
        findingIndex: input.findingIndex,
        findingTitle: input.findingTitle,
        feedback: input.feedback,
        githubLogin: input.githubLogin,
        comment: input.comment ?? null
      }
    });
    return toFindingFeedbackRecord(row);
  }

  async listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]> {
    const rows = await (this.prisma as any).findingFeedback.findMany({
      where: { reportId },
      orderBy: { createdAt: "asc" }
    });
    return rows.map(toFindingFeedbackRecord);
  }

  async getFindingFeedbackSummary(reportId: string): Promise<FindingFeedbackSummaryDto> {
    const feedbacks = await (this.prisma as any).findingFeedback.findMany({ where: { reportId } });
    const byFeedback: Record<string, number> = {};
    for (const fb of feedbacks) {
      byFeedback[fb.feedback] = (byFeedback[fb.feedback] ?? 0) + 1;
    }
    return { total: feedbacks.length, by_feedback: byFeedback };
  }
```

---

### Task 5: In-Memory Store — 实现 TeamMemory + FindingFeedback

**Files:**
- Modify: `apps/api/src/testing/in-memory-shipguard-store.ts`

- [ ] **Step 1: 添加 import 和数据存储**

在文件顶部的 import 中添加新类型。在类中添加:

```typescript
  readonly teamMemories: TeamMemoryRecord[] = [];
  readonly teamMemoryVersions: TeamMemoryVersionRecord[] = [];
  readonly findingFeedbacks: FindingFeedbackRecord[] = [];
```

- [ ] **Step 2: 实现 TeamMemory 方法**

参照 `createRule`/`updateRule` 的 in-memory 模式:

```typescript
  async createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord> {
    const id = `tmem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();
    const record: TeamMemoryRecord = {
      id,
      organizationId: input.organizationId,
      repoId: input.repoId ?? null,
      scope: input.scope ?? "organization",
      memoryType: input.memoryType,
      content: input.content,
      source: input.source ?? "manual",
      confidence: input.confidence ?? 1.0,
      status: "active",
      currentVersion: 1,
      createdBy: input.createdBy ?? null,
      updatedBy: null,
      latestContent: input.content,
      createdAt: now,
      updatedAt: now
    };
    this.teamMemories.push(record);
    this.teamMemoryVersions.push({
      id: `tmemv_${Date.now()}`,
      memoryId: id,
      version: 1,
      content: input.content,
      createdAt: now
    });
    return record;
  }

  async getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null> {
    return this.teamMemories.find((m) => m.id === memoryId) ?? null;
  }

  async listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]> {
    return this.teamMemories.filter((m) => {
      if (m.organizationId !== organizationId) return false;
      if (filters?.memoryType && m.memoryType !== filters.memoryType) return false;
      if (filters?.status && m.status !== filters.status) return false;
      return true;
    });
  }

  async updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null> {
    const idx = this.teamMemories.findIndex((m) => m.id === input.memoryId);
    if (idx === -1) return null;
    const existing = this.teamMemories[idx];
    const updated = { ...existing, updatedAt: new Date() };
    if (input.status !== undefined) updated.status = input.status;
    if (input.confidence !== undefined) updated.confidence = input.confidence;
    if (input.updatedBy !== undefined) updated.updatedBy = input.updatedBy;
    if (input.content !== undefined && input.content !== existing.content) {
      updated.content = input.content;
      updated.currentVersion = existing.currentVersion + 1;
      updated.latestContent = input.content;
      this.teamMemoryVersions.push({
        id: `tmemv_${Date.now()}`,
        memoryId: input.memoryId,
        version: updated.currentVersion,
        content: input.content,
        createdAt: new Date()
      });
    }
    this.teamMemories[idx] = updated;
    return updated;
  }

  async appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord> {
    const record: TeamMemoryVersionRecord = {
      id: `tmemv_${Date.now()}`,
      memoryId: input.memoryId,
      version: input.version,
      content: input.content,
      createdAt: new Date()
    };
    this.teamMemoryVersions.push(record);
    return record;
  }

  async getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null> {
    const versions = this.teamMemoryVersions.filter((v) => v.memoryId === memoryId);
    return versions.sort((a, b) => b.version - a.version)[0] ?? null;
  }
```

- [ ] **Step 3: 实现 FindingFeedback 方法**

```typescript
  async createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord> {
    const id = `ffb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const report = this.reports.find((r) => r.id === input.reportId);
    const record: FindingFeedbackRecord = {
      id,
      organizationId: report?.organizationId ?? "org_1",
      reportId: input.reportId,
      findingIndex: input.findingIndex,
      findingTitle: input.findingTitle,
      feedback: input.feedback,
      githubLogin: input.githubLogin,
      comment: input.comment ?? null,
      createdAt: new Date()
    };
    this.findingFeedbacks.push(record);
    return record;
  }

  async listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]> {
    return this.findingFeedbacks.filter((f) => f.reportId === reportId);
  }

  async getFindingFeedbackSummary(reportId: string): Promise<FindingFeedbackSummaryDto> {
    const feedbacks = this.findingFeedbacks.filter((f) => f.reportId === reportId);
    const byFeedback: Record<string, number> = {};
    for (const fb of feedbacks) {
      byFeedback[fb.feedback] = (byFeedback[fb.feedback] ?? 0) + 1;
    }
    return { total: feedbacks.length, by_feedback: byFeedback };
  }
```

- [ ] **Step 4: 添加 import 到 port 和 shared**

确保 `FindingFeedbackSummaryDto` 在 import 中:
```typescript
import type { FindingFeedbackSummaryDto } from "@shipguard/shared";
```

---

### Task 6: Team Memory Controller

**Files:**
- Create: `apps/api/src/team-memory.controller.ts`
- Modify: `apps/api/src/app.module.ts`

- [ ] **Step 1: 创建 Team Memory Controller**

创建 `apps/api/src/team-memory.controller.ts`:

```typescript
import {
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

const VALID_STATUSES = new Set(["active", "disabled", "archived"]);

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
```

- [ ] **Step 2: 注册 Controller**

在 `apps/api/src/app.module.ts` 中 import 并添加 `TeamMemoryController` 到 controllers 数组。

---

### Task 7: Finding Feedback Controller

**Files:**
- Create: `apps/api/src/finding-feedback.controller.ts`
- Modify: `apps/api/src/app.module.ts`

- [ ] **Step 1: 创建 Finding Feedback Controller**

创建 `apps/api/src/finding-feedback.controller.ts`:

```typescript
import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { FINDING_FEEDBACK_LABELS, FindingFeedbackLabel } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

interface SubmitFindingFeedbackBody {
  finding_index: number;
  finding_title: string;
  feedback: string;
  github_login?: string;
  comment?: string;
}

@Controller()
export class FindingFeedbackController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  @Post("/api/v1/findings/feedback")
  async submitFeedback(
    @Body() body: SubmitFindingFeedbackBody,
    @Req() request: Request
  ): Promise<unknown> {
    const allowedSet = new Set<string>(FINDING_FEEDBACK_LABELS);
    if (typeof body.finding_index !== "number" || body.finding_index < 0) {
      throw new NotFoundException("finding_index must be a non-negative number");
    }
    if (!body.finding_title) {
      throw new NotFoundException("finding_title is required");
    }
    if (!body.feedback || !allowedSet.has(body.feedback)) {
      throw new NotFoundException(`Invalid feedback. Must be one of: ${FINDING_FEEDBACK_LABELS.join(", ")}`);
    }

    const comment = body.comment?.slice(0, 2000) ?? null;
    const githubLogin = body.github_login ?? "anonymous";

    const record = await this.store.createFindingFeedback({
      reportId: "",
      findingIndex: body.finding_index,
      findingTitle: body.finding_title,
      feedback: body.feedback,
      githubLogin,
      comment
    });

    return apiOk(
      {
        id: record.id,
        finding_index: record.findingIndex,
        finding_title: record.findingTitle,
        feedback: record.feedback,
        github_login: record.githubLogin,
        comment: record.comment,
        created_at: record.createdAt.toISOString()
      },
      request
    );
  }

  @Post("/api/v1/reports/:reportId/findings/:findingIndex/feedback")
  async submitReportFindingFeedback(
    @Param("reportId") reportId: string,
    @Param("findingIndex") findingIndex: string,
    @Body() body: { feedback?: string; finding_title?: string; github_login?: string; comment?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const allowedSet = new Set<string>(FINDING_FEEDBACK_LABELS);
    if (!body.feedback || !allowedSet.has(body.feedback)) {
      throw new NotFoundException(`Invalid feedback. Must be one of: ${FINDING_FEEDBACK_LABELS.join(", ")}`);
    }

    const idx = parseInt(findingIndex, 10);
    if (isNaN(idx) || idx < 0) {
      throw new NotFoundException("findingIndex must be a non-negative number");
    }

    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const findings = report.findings ?? [];
    const finding = findings[idx];
    const findingTitle = body.finding_title ?? finding?.title ?? `Finding #${idx}`;

    const comment = body.comment?.slice(0, 2000) ?? null;
    const githubLogin = body.github_login ?? "anonymous";

    const record = await this.store.createFindingFeedback({
      reportId,
      findingIndex: idx,
      findingTitle,
      feedback: body.feedback,
      githubLogin,
      comment
    });

    await this.store.appendAuditLog({
      organizationId: report.organizationId,
      actorType: "internal",
      action: "finding_feedback_submitted",
      resourceType: "analysis_report",
      resourceId: reportId,
      metadata: {
        finding_index: idx,
        feedback: body.feedback,
        has_comment: Boolean(body.comment)
      }
    });

    return apiOk(
      {
        id: record.id,
        report_id: record.reportId,
        finding_index: record.findingIndex,
        finding_title: record.findingTitle,
        feedback: record.feedback,
        github_login: record.githubLogin,
        comment: record.comment,
        created_at: record.createdAt.toISOString()
      },
      request
    );
  }

  @Get("/api/v1/reports/:reportId/finding-feedback-summary")
  async getSummary(
    @Param("reportId") reportId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const summary = await this.store.getFindingFeedbackSummary(reportId);
    return apiOk(summary, request);
  }
}
```

- [ ] **Step 2: 注册 Controller**

在 `apps/api/src/app.module.ts` 中 import 并添加 `FindingFeedbackController` 到 controllers 数组。

---

### Task 8: Worker Store — 添加 Team Memory 查询

**Files:**
- Modify: `apps/worker/src/persistence/worker-store.port.ts`
- Modify: `apps/worker/src/persistence/prisma-worker-store.ts`
- Modify: `apps/worker/src/testing/in-memory-worker-store.ts`

- [ ] **Step 1: 添加接口到 worker-store.port.ts**

在 `CustomRuleForAnalysis` 接口后面添加:

```typescript
export interface TeamMemoryForAnalysis {
  id: string;
  memory_type: string;
  scope: string;
  content: string;
  confidence: number;
}
```

在 `WorkerStore` 接口中 `listEnabledRulesByOrganization` 后面添加:

```typescript
  listActiveTeamMemories(organizationId: string, repoId?: string): Promise<TeamMemoryForAnalysis[]>;
```

- [ ] **Step 2: 实现 prisma-worker-store.ts**

```typescript
  async listActiveTeamMemories(organizationId: string, repoId?: string): Promise<TeamMemoryForAnalysis[]> {
    const where: any = { organizationId, status: "active" };
    const memories = await (this.prisma as any).teamMemory.findMany({ where, orderBy: { confidence: "desc" } });
    return memories.map((m: any) => ({
      id: m.id,
      memory_type: m.memoryType,
      scope: m.scope,
      content: m.content,
      confidence: m.confidence
    }));
  }
```

- [ ] **Step 3: 实现 in-memory-worker-store.ts**

```typescript
  async listActiveTeamMemories(organizationId: string, repoId?: string): Promise<TeamMemoryForAnalysis[]> {
    return [];
  }
```

---

### Task 9: Evidence Pack + LLM — 注入 Team Memory

**Files:**
- Modify: `apps/worker/src/analysis/evidence-pack.ts`
- Modify: `apps/worker/src/analysis/llm-analysis-engine.ts`
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts`

- [ ] **Step 1: 修改 buildEvidencePackV1 接受 teamMemories 参数**

在 `buildEvidencePackV1` 函数签名中，在 `customRules` 参数后面添加:

```typescript
  teamMemories?: import("../persistence/worker-store.port").TeamMemoryForAnalysis[]
```

在函数体内，构建 `pack` 对象时添加 `team_memories`:

```typescript
  team_memories: teamMemories?.map((m) => ({
    id: m.id,
    memory_type: m.memory_type,
    scope: m.scope,
    content: m.content,
    confidence: m.confidence
  }))
```

- [ ] **Step 2: 修改 LlmAnalysisEngine.analyze 传递 teamMemories**

在 `analyze` 方法签名中添加参数:

```typescript
    teamMemories?: import("../persistence/worker-store.port").TeamMemoryForAnalysis[]
```

传递给 `buildEvidencePackV1`:

```typescript
    const evidencePack = buildEvidencePackV1(
      bundle, context, changeGraph, security, templateRules, customRules, teamMemories
    );
```

- [ ] **Step 3: 更新 LLM system prompts**

在 `summarySystemPrompt()` 中添加:

```
"If team_memories are present, treat them as accumulated team knowledge. Use them to calibrate risk assessment based on team-specific context (e.g., known risky modules, owner expertise, review preferences)."
```

在 `riskSystemPrompt()` 中添加:

```
"If team_memories are present, use them as team-specific risk context. Risk path and owner_mapping memories help identify files that deserve extra scrutiny. Review preference memories inform finding severity calibration."
```

- [ ] **Step 4: 修改 AnalysisJobProcessor 加载 Team Memory**

在 `process` 方法中，`customRules` 加载后添加:

```typescript
      const teamMemories = await this.store.listActiveTeamMemories(
        bundle.analysisJob.organizationId
      );
```

传递给 `analyze`:

```typescript
      let analysisReport = await this.analysisEngine.analyze(
        bundle,
        contextRecord,
        changeGraph,
        securitySignals,
        templateRules,
        customRules,
        teamMemories
      );
```

---

### Task 10: E2E 测试 — Team Memory + Finding Feedback

**Files:**
- Modify: `apps/api/src/app.e2e.spec.ts`

- [ ] **Step 1: 添加 Team Memory 测试用例**

在 Rules Editor 测试后面添加 describe 块:

```typescript
describe("Team Memory API", () => {
  it("creates a team memory and lists it", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({
        memory_type: "review_preference",
        content: "Always require at least 2 reviewers for payment-related changes"
      })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.memory_type, "review_preference");
        assert.equal(body.data.status, "active");
        assert.equal(body.data.confidence, 1.0);
        assert.equal(body.data.current_version, 1);
      });

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].memory_type, "review_preference");
      });
  });

  it("gets a single memory by ID", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ memory_type: "risk_path", content: "src/payment/** is high-risk" })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/memories/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, created.body.data.id);
        assert.equal(body.data.memory_type, "risk_path");
      });
  });

  it("updates a memory and creates a new version", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ memory_type: "module_note", content: "v1 note" })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/memories/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ content: "v2 note updated", confidence: 0.85 })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.current_version, 2);
        assert.equal(body.data.confidence, 0.85);
      });
  });

  it("disables a memory", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ memory_type: "rule", content: "some rule" })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/memories/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ status: "disabled" })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.status, "disabled");
      });
  });

  it("viewer cannot create memories", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .send({ memory_type: "rule", content: "test" })
      .expect(403);
  });

  it("viewer can list memories", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .expect(200);
  });

  it("filters memories by type", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/memories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ memory_type: "owner_mapping", content: "Alice owns payment module" })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/memories?memory_type=owner_mapping`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].memory_type, "owner_mapping");
      });
  });
});
```

- [ ] **Step 2: 添加 Finding Feedback 测试用例**

```typescript
describe("Finding Feedback API", () => {
  it("submits finding feedback for a report finding", async () => {
    const reportId = "report_job_7_head456";
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportId}/findings/0/feedback`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .send({
        feedback: "useful",
        finding_title: "Missing rollback",
        comment: "Good catch"
      })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.feedback, "useful");
        assert.equal(body.data.finding_index, 0);
        assert.equal(body.data.report_id, reportId);
      });
  });

  it("rejects invalid feedback labels", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/reports/report_job_7_head456/findings/0/feedback")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .send({ feedback: "amazing" })
      .expect(404);
  });

  it("returns finding feedback summary", async () => {
    const reportId = "report_job_7_head456";
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportId}/findings/1/feedback`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .send({
        feedback: "false_positive",
        finding_title: "Unused import"
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/reports/${reportId}/finding-feedback-summary`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.total, 1);
        assert.equal(body.data.by_feedback.false_positive, 1);
      });
  });

  it("returns 404 for non-existent report", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/reports/nonexistent/findings/0/feedback")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .send({ feedback: "useful", finding_title: "test" })
      .expect(404);
  });
});
```

- [ ] **Step 3: 运行全部测试验证**

Run: `$env:PATH = "C:\Users\<user>\AppData\Roaming\npm;" + $env:PATH; $env:DATABASE_URL = "postgresql://dummy:dummy@localhost:5432/dummy"; pnpm --filter api test`
Expected: 全部 PASS（原有 179 + 新增 ~11 = ~190 pass）

---

### Task 11: Lint + Typecheck 验证

**Files:**
- None（验证步骤）

- [ ] **Step 1: 运行 lint**

Run: `$env:PATH = "C:\Users\<user>\AppData\Roaming\npm;" + $env:PATH; pnpm run lint`
Expected: PASS

- [ ] **Step 2: 运行 typecheck**

Run: `$env:DATABASE_URL = "postgresql://dummy:dummy@localhost:5432/dummy"; pnpm run typecheck`
Expected: PASS

---

## 自查清单

1. **Spec coverage:**
   - `team_memory` 表（Prisma model） → Task 1
   - `TeamMemoryVersion` 版本化 → Task 1
   - `FindingFeedback` 表 → Task 1
   - Finding Feedback DTO → Task 2
   - Team Memory in Evidence Pack → Task 2 + Task 9
   - Store port 接口 → Task 3
   - Prisma store 实现 → Task 4
   - In-memory store 实现 → Task 5
   - Team Memory Controller (list/create/get/update) → Task 6
   - Finding Feedback Controller (POST + GET summary) → Task 7
   - Worker 查询 active memories → Task 8
   - Evidence Pack 注入 team_memories → Task 9
   - LLM prompt 更新 → Task 9
   - Worker processor 集成 → Task 9
   - E2E 测试 → Task 10

2. **Placeholder scan:** 无 TBD/TODO/placeholder

3. **Type consistency:** `TeamMemoryRecord`, `FindingFeedbackRecord`, `TeamMemoryForAnalysis`, `FindingFeedbackSummaryDto` 类型在所有使用处一致
