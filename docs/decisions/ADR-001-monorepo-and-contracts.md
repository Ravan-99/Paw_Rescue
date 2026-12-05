# ADR-001: Monorepo Structure & OpenAPI-First Contract

- **Status:** Accepted
- **Date:** 2026-12-05
- **Context:** Multiple sub-agents and team members work concurrently on Frontend, Backend, Database, and QA.
- **Decision:** Use a single monorepo (`/frontend`, `/backend`, `/supabase`, `/docs`, `/.github`) with `/docs/api/openapi.yaml` (OpenAPI 3.1) as the shared contract authored before implementation.
- **Consequences:** Enables atomic cross-layer PRs, unified CI checks, and parallel agent execution without API drift.
