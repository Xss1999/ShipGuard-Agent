# ShipGuard-Agent

<p align="right">
  <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <strong>AI-Powered GitHub PR Trust Review System</strong><br>
  Automatically analyzes pull requests, generates DeepSeek-backed security review reports, and publishes results via GitHub Checks
</p>

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Core Data Flow](#core-data-flow)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Core Features](#core-features)
- [Data Model](#data-model)
- [Deployment](#deployment)
- [Monitoring](#monitoring)
- [CI/CD](#cicd)
- [Local Development](#local-development)
- [Environment Variables](#environment-variables)
- [API Reference](#api-reference)
- [Integrations](#integrations)
- [License](#license)

---

## Overview

ShipGuard-Agent is a **GitHub App-based PR intelligent review platform** that provides:

- **Automated PR Review** — Receives GitHub Webhooks, collects PR context (diff, files, CI status), and invokes DeepSeek LLM to generate security analysis reports
- **GitHub Checks Integration** — Review results are displayed directly on the PR page as GitHub Check Runs
- **Report Detail Page** — Full analysis report UI: risk summary, findings list, evidence pack, ChangeGraph Lite, feedback submission
- **Auto Merge** — 8-step safety check (risk level → CI status → Findings → file paths → file count → tests → policy → cooldown window)
- **Policy-as-Code** — Policy engine with DSL condition syntax and built-in policy templates
- **Delivery Workflow** — End-to-end delivery orchestration: plan generation → risk assessment → agent implementation → test generation → PR creation → human review → merge → release gate
- **Enterprise Governance** — SSO (SAML/OIDC), custom RBAC, compliance reports (SOC2/ISO27001), BYO LLM
- **External Agents** — Execute auto-fix, test generation, and bug fixes via OpenCode CLI or DeepSeek API

---

## Architecture

![ShipGuard-Agent Architecture](./docs/assets/shipguard-architecture.png)

```
                         ┌─────────────────────────────────────────┐
                         │            GitHub Platform              │
                         │  Webhooks │ Checks │ PRs │ Issues       │
                         └──────┬─────────────┬────────────────────┘
                                │             │
                    Webhook     ▼             │  Merge/Status API
                   (HMAC)  ┌────────┐         │
                           │  API   │◄────────┘
                           │ (3001) │
                           └───┬────┘
                               │
                    ┌──────────┼──────────┐
                    │          │          │
                    ▼          ▼          ▼
              ┌──────────┐ ┌────────┐ ┌─────────────┐
              │  Worker  │ │  Web   │ │ Agent-Runner │
              │  (3010)  │ │ (3002) │ │   (3011)    │
              └────┬─────┘ └───┬────┘ └──────┬──────┘
                   │            │             │
                   ▼            ▼             ▼
              ┌─────────┐ ┌─────────┐  ┌───────────┐
              │ DeepSeek│ │ Browser │  │ OpenCode  │
              │   LLM   │ └─────────┘  │    CLI    │
              └─────────┘              └───────────┘
                   │
              ┌────┴────┐
              │PG + Redis│
              │ (Shared) │
              └─────────┘
```

---

## Core Data Flow

![ShipGuard-Agent Core Data Flow](./docs/assets/shipguard-core-data-flow.png)

---

## Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| **Language** | TypeScript | 5.9.3 (ES2022) |
| **Runtime** | Node.js | 24 (Alpine) |
| **API Framework** | NestJS + Express | 11.1 / 5.2 |
| **Frontend** | Next.js + React | 16.2 / 19.2 |
| **ORM** | Prisma | 7.8.0 |
| **Database** | PostgreSQL | 16 |
| **Queue** | BullMQ (Redis) | 5.66.0 / 7 |
| **LLM** | DeepSeek API | deepseek-v4-flash |
| **Package Manager** | pnpm (monorepo) | 10.33.2 |
| **Containers** | Docker Compose | — |
| **Monitoring** | Prometheus + Grafana | — |
| **Tunnel** | Cloudflare Tunnel | — |

---

## Project Structure

```
ShipGuard-Agent/
├── apps/
│   ├── api/                  # NestJS API gateway + Webhook receiver
│   ├── web/                  # Next.js frontend (App Router)
│   ├── worker/               # BullMQ analysis worker
│   └── agent-runner/         # External agent orchestrator
├── packages/
│   └── shared/               # Shared types, enums, constants
├── prisma/                   # Prisma Schema (40+ models)
├── deploy/
│   ├── online/               # Production Dockerfile + Compose
│   ├── monitoring/           # Prometheus + Grafana config
│   └── scripts/              # Deploy scripts + entrypoints
├── scripts/                  # Dev/ops scripts
├── docs/                     # Documentation
└── .github/workflows/        # CI + CD GitHub Actions
```

### Four Applications

| App | Package | Port | Responsibility |
|-----|---------|------|---------------|
| **API** | `@shipguard/api` | 3001 | GitHub Webhook receiver + REST API gateway (14+ controllers) |
| **Web** | `@shipguard/web` | 3002 | GitHub OAuth auth + report details + 25 dashboard pages |
| **Worker** | `@shipguard/worker` | 3010 | BullMQ consumer: PR context collection, LLM analysis, GitHub Checks publishing |
| **Agent Runner** | `@shipguard/agent-runner` | 3011 | External agent orchestration: auto-fix, test generation, bug fixes |

---

## Core Features

### PR Analysis Pipeline

```
GitHub Webhook → API → BullMQ Queue → Worker
                                      ├── 1. PR context extraction (diff, files, checks)
                                      ├── 2. Security scanning (prompt injection / secret detection)
                                      ├── 3. DeepSeek LLM analysis
                                      ├── 4. Generate analysis report (findings + evidence)
                                      └── 5. Publish GitHub Check Run
```

### Module Overview

| Module | Description |
|--------|------------|
| **Webhooks** | GitHub/Jira/Linear webhook reception with HMAC signature verification |
| **Intelligence** | Org-level engineering dashboard: risk heatmap, AI code impact, review pressure, health score |
| **Policy Engine** | Policy-as-Code DSL engine with condition expressions and policy templates |
| **Auto Merge** | 8-step safety check + cooldown window for automated low-risk PR merging |
| **Delivery Workflow** | Autonomous workflow orchestration: 12-step complete delivery pipeline |
| **Delivery Graph** | Repo-level delivery topology graph (DAG), supports 5 dependency manifest formats |
| **Autopilot** | Auto-progression engine, rollback controller, multi-env promotion, anomaly detection |
| **Enterprise** | SSO (SAML/OIDC), custom RBAC, compliance reports (SOC2/ISO27001), BYO LLM |
| **Releases** | Release lifecycle management: risk analysis, Rollout/Rollback/Monitoring Plans |
| **Bug-to-Fix** | Sentry errors → auto-fix pipeline → Draft PR |
| **Tech Debt Radar** | Compute tech debt hotspots from analysis reports |
| **Refactor Planner** | AI-assisted refactoring planning: phase splitting, risk paths, compatibility boundaries |
| **Commands** | `@shipguard re-analyze|status|explain|pause|resume` GitHub comment commands |
| **Memory Crystallizer** | Auto-generate team memory from review feedback (risk paths, preferences, tests, owners) |

### Security Layer

- **Three-tier guards**: RateLimitGuard → InternalApiGuard → RbacGuard
- **HMAC signature verification**: GitHub Webhooks use `X-Hub-Signature-256` (timingSafeEqual)
- **Jira webhook auth**: Independent provider signature verification
- **Env var validation**: Zod schema validates all required env vars at startup
- **Connection pool**: `connection_limit=5&pool_timeout=10` prevents connection leaks
- **Graceful shutdown**: `enableShutdownHooks()` ensures proper connection cleanup

### Frontend (25 Pages)

| Route | Page |
|-------|------|
| `/dashboard` | Dashboard home — org/repo list, PR table |
| `/dashboard/analytics` | Analytics dashboard — risk distribution, value report |
| `/dashboard/reports` | Report list — filtering, sorting, cursor pagination |
| `/dashboard/intelligence` | Intelligence dashboard — health score, sub-metrics |
| `/dashboard/policies` | Security policies — CRUD + condition editing |
| `/dashboard/delivery-graph` | Delivery graph — DAG visualization, node details |
| `/dashboard/auto-merge` | Auto-merge configuration |
| `/dashboard/delivery-workflows` | Delivery workflow definitions |
| `/dashboard/autopilot` | Autopilot dashboard + gate approval + delivery analytics |
| `/dashboard/releases` | Release management |
| `/dashboard/rules` | Team rules editor |
| `/dashboard/memories` | Team memory management |
| `/dashboard/enterprise` | Enterprise settings — SSO/RBAC/LLM config |
| `/dashboard/agent-tasks` | Agent task tracking |
| `/dashboard/audit-logs` | Audit log |
| `/dashboard/tech-debt` | Tech debt scanning |
| `/dashboard/dependencies` | Dependency scanning |
| `/dashboard/bug-to-fix` | Bug fix tracking |
| `/dashboard/plans/[planId]` | Engineering plan detail |
| `/reports/[reportId]` | Analysis report detail — full analysis view |

**UI Features**: Error boundaries (root + dashboard), skeleton loading states, form validation, accessibility (ARIA), responsive layout (760px breakpoint)

---

## Data Model

The Prisma Schema contains **40+ models** across core domains:

- **Organization**: `Organization` → `User` (via `OrganizationMember`) — multi-tenant
- **GitHub Integration**: `GithubInstallation`, `WebhookEvent`, `GithubCheckRun`
- **Analysis Pipeline**: `AnalysisJob` → `PullRequestContext` → `AnalysisReport` → `ReportFeedback` / `FindingFeedback`
- **Agent Execution**: `ExternalAgent` → `AgentTask` → `AgentPatch` + `AgentActionLog`
- **Delivery OS**: `DeliveryNode` → `DeliveryEdge` (directed graph), `DeliveryWorkflow` → `WorkflowStepExecution`
- **Release Management**: `Release` → `ReleaseReport`, `RolloutPlan`, `RollbackPlan`, `MonitoringPlan`
- **Policy Engine**: `Policy` + `PolicyRule`, `AutoMergeConfig` → `AutoMergeLog`
- **Enterprise Governance**: `SSOConfig`, `CustomRole` → `RoleAssignment`, `ComplianceReport`
- **Knowledge Management**: `TeamMemory` → `TeamMemoryVersion`, `Rule` → `RuleVersion`
- **Operations**: `AuditLog`, `EngineeringPlan`, `DebtRadarSnapshot`

---

## Deployment

### Production Environment (11 Containers)

| Service | Container | Port | Resource Limit | Description |
|---------|-----------|------|---------------|-------------|
| PostgreSQL 16 | `shipguard_postgres` | 55432 | 256M | Primary database |
| Redis 7 | `shipguard_redis` | 56379 | — | Queue + cache (AOF) |
| API | `shipguard_api` | **3001** | 512M | NestJS API |
| Worker | `shipguard_worker` | 3010 (internal) | 512M | Analysis worker |
| Agent Runner | `shipguard_agent_runner` | 3011 (internal) | 1024M | External agent |
| Web | `shipguard_web` | **3002** | 512M | Next.js frontend |
| Cloudflared (API) | `shipguard_cloudflared` | — | 64M | API webhook tunnel |
| Cloudflared (Web) | `shipguard_cloudflared_web` | — | 64M | Web access tunnel |
| Prometheus | `shipguard_prometheus` | 9090 (internal) | 256M | Metrics collection |
| Grafana | `shipguard_grafana` | **3003** | 256M | Visualization dashboard |

### Quick Deploy

```bash
# Production
cp deploy/online/env.online.example /opt/shipguard/.env.online
# Edit .env.online with actual configuration
docker compose -f deploy/online/docker-compose.online.yml up -d

# Or use deploy script (offline servers)
bash deploy/scripts/deploy.sh full
```

---

## Monitoring

### Prometheus Scrape Targets

| Target | Endpoint | Interval |
|--------|----------|----------|
| API | `shipguard_api:3001/metrics` | 15s |
| Worker | `shipguard_worker:3010/metrics` | 15s |
| Agent Runner | `shipguard_agent_runner:3011/metrics` | 15s |

### Grafana Pre-configured Dashboard

**ShipGuard API Dashboard** includes:
- API status gauge
- HTTP request total (stat)
- Memory usage timeline (heap_used / RSS)
- Queue depth timeline (analysis / plan_analysis / agent_task)
- CPU usage timeline

Access: `http://<server>:3003` (anonymous read-only)

---

## CI/CD

### GitHub Actions

| Workflow | Trigger | Steps |
|----------|---------|-------|
| **CI** | push/PR to `main`/`dev` | Lint → TypeCheck → Test → Build (4 parallel jobs) |
| **CD** | push to `main` | SSH → git pull → pnpm build → docker compose up → smoke test |

### Local Deploy Script

```bash
bash deploy/scripts/deploy.sh full      # Full deploy (build images + migrate + start)
bash deploy/scripts/deploy.sh quick     # Quick restart (no image rebuild)
bash deploy/scripts/deploy.sh web [tar] # Web incremental deploy
bash deploy/scripts/deploy.sh rollback  # Rollback to previous image
bash deploy/scripts/deploy.sh status    # Show all service status
```

---

## Local Development

### Prerequisites

- Node.js 24+
- pnpm 10.33.2+
- Docker (for PostgreSQL + Redis)

### Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Start middleware
docker compose up -d shipguard_postgres shipguard_redis

# 3. Configure environment
cp .env.example .env.local
# Edit .env.local with actual configuration

# 4. Generate Prisma Client
pnpm prisma:generate

# 5. Start dev servers
pnpm dev:api       # API (http://localhost:3001)
pnpm dev:web       # Web (http://localhost:3000)
pnpm dev:worker    # Worker
```

### Common Commands

```bash
pnpm test          # Run tests
pnpm lint          # Lint
pnpm build         # Build all apps
pnpm typecheck     # Type check
```

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `REDIS_URL` | ✅ | Redis connection string |
| `DEEPSEEK_API_KEY` | ✅ | DeepSeek LLM API Key |
| `GITHUB_APP_ID` | ✅ | GitHub App ID |
| `GITHUB_APP_PRIVATE_KEY` | ✅ | GitHub App private key |
| `GITHUB_APP_TOKEN` | ✅ | GitHub App Token |
| `SESSION_SECRET` | ✅ | Web session signing secret |
| `SHIPGUARD_ENCRYPTION_KEY` | ✅ | AES-256-GCM encryption key |
| `SHIPGUARD_INTERNAL_TOKEN` | ✅ | API internal auth token |
| `SHIPGUARD_ENCRYPTION_SALT` | ✅ | Encryption salt |
| `SHIPGUARD_API_CORS_ORIGINS` | ❌ | CORS allowed origins (comma-separated) |
| `JIRA_INSTANCE_URL` | ❌ | Jira Cloud instance URL |
| `JIRA_USER_EMAIL` | ❌ | Jira API email |
| `JIRA_API_TOKEN` | ❌ | Jira API Token |
| `LINEAR_API_KEY` | ❌ | Linear API Key |
| `SLACK_WEBHOOK_URL` | ❌ | Slack Webhook URL |
| `SENTRY_DSN` | ❌ | Sentry DSN |
| `PROMETHEUS_URL` | ❌ | Prometheus URL |
| `GRAFANA_ADMIN_PASSWORD` | ❌ | Grafana admin password (production) |

See `.env.example` and `deploy/online/env.online.example` for the complete list.

---

## API Reference

### Webhooks

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/webhooks/github` | HMAC signature | GitHub Webhook receiver |
| POST | `/webhooks/jira` | Provider signature | Jira Webhook receiver |

### Core API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/healthz` | Health check (public) |
| GET | `/metrics` | Prometheus metrics |
| GET | `/api/v1/organizations` | List organizations |
| GET | `/api/v1/orgs/{org_id}/repositories` | List repositories |
| GET/PATCH | `/api/v1/repositories/{repo_id}/settings` | Repository settings |
| GET | `/api/v1/repositories/{repo_id}/rules` | Review rules |
| GET | `/api/v1/repositories/{repo_id}/pull-requests` | List PRs |
| POST | `/api/v1/pull-requests/{pr_id}/analysis-jobs` | Trigger analysis |
| GET | `/api/v1/analysis-jobs/{job_id}/report` | Analysis report |
| GET | `/api/v1/reports/{report_id}` | Report detail |
| GET | `/api/v1/ops/alpha-metrics` | Alpha metrics |

All `/api/v1/**` routes require the `X-ShipGuard-Internal-Token` header.

---

## Integrations

| Integration | Purpose | Config |
|-------------|---------|--------|
| **GitHub REST API** | Webhooks, Merge, Status, PR Files | `GITHUB_APP_*` |
| **Jira Cloud REST v3** | Issue read, comments | `JIRA_*` |
| **Linear GraphQL API** | Issue read, comments | `LINEAR_API_KEY` |
| **DeepSeek LLM** | PR analysis, code review | `DEEPSEEK_API_KEY` |
| **OpenCode CLI** | External agent execution | `OPENCODE_*` |
| **Sentry** | Error reporting | `SENTRY_DSN` |
| **Slack** | Notification push | `SLACK_WEBHOOK_URL` |
| **LaunchDarkly** | Feature flags | DB config |
| **OIDC/SAML** | Enterprise SSO | DB config |

---

## License

This project is licensed under the [MIT License](./LICENSE).
