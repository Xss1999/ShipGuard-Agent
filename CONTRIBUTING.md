# Contributing to ShipGuard-Agent

Thank you for your interest in contributing to ShipGuard-Agent. This guide covers the development workflow and standards.

## Development Setup

- Node.js 24+
- pnpm 10.33.2+
- Docker (for PostgreSQL 16 + Redis 7)

```bash
pnpm install
docker compose up -d shipguard_postgres shipguard_redis
cp .env.example .env.local
pnpm prisma:generate
```

## Fork and Branch Workflow

1. Fork the repository on GitHub
2. Create a feature branch from `dev`: `git checkout -b feat/my-feature`
3. Make your changes and commit
4. Push to your fork and open a pull request against `dev`

Branch naming convention: `feat/description`, `fix/description`, `chore/description`, `docs/description`.

## Commit Convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add auto-merge cooldown window
fix: correct HMAC signature verification for large payloads
docs: update deployment configuration reference
chore: upgrade prisma to 7.8.0
```

Allowed types: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `style`, `perf`, `ci`.

## Pull Request Process

1. Ensure all CI checks pass (lint, typecheck, test, build)
2. Update documentation if your change affects public APIs or configuration
3. Add tests for new functionality
4. Keep PRs focused on a single concern
5. Request review from maintainers

## Code Style

- TypeScript with strict mode enabled
- ESLint via `eslint.config.mjs` — run `pnpm lint` before committing
- No `any` types unless absolutely necessary
- Use the existing patterns in the codebase (NestJS decorators, Prisma queries, etc.)

## Testing

- Run `pnpm test` to execute all tests
- Write unit tests for new services and utilities
- Write integration tests for API endpoints
- Aim for meaningful coverage rather than 100% line coverage

## Directory Structure Overview

```
apps/
  api/              NestJS API gateway
  web/              Next.js frontend
  worker/           BullMQ analysis worker
  agent-runner/     External agent orchestrator
packages/
  shared/           Shared types, enums, constants
prisma/             Database schema and migrations
deploy/             Docker, monitoring, deployment scripts
```

## Questions

Open a [GitHub Discussion](https://github.com/Xss1999/ShipGuard-Agent/discussions) for questions or suggestions before filing issues.
