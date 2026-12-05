# PawRescue — Build Progress Log

> Single running log of completed work, verification evidence, and known issues.

## Phase 1: Design, Architecture & Repo Scaffold (`v0.1.0`) — ✅ Complete
- **Done:**
  - Linked GitHub remote `https://github.com/Ravan-99/Paw_Rescue.git` and configured `main` + `develop` branches.
  - Initialized GSD `.gsd/SPEC.md` (FINALIZED), `.gsd/ROADMAP.md`, and `.gsd/STATE.md`.
  - Created monorepo scaffold (`/frontend`, `/backend`, `/supabase`, `/docs`, `/.github`), `.gitignore`, `.env.example`.
  - Authored OpenAPI 3.1 contract (`/docs/api/openapi.yaml`).
  - Authored Mermaid architecture diagram (`/docs/architecture.md`) and ADRs (`/docs/decisions/ADR-001`..`ADR-004`).
  - Configured `.coderabbit.yaml`, PR/issue templates, and GitHub Actions CI skeleton (`/.github/workflows/ci.yml`).
- **Verified:**
  - All Phase 1 deliverable files present and non-empty.
  - `coderabbit auth status` authenticated (`Ravan-99`).
- **Known Issues / Pending Inputs:**
  - `gh` CLI is not installed locally (PRs can be opened via GitHub web UI or after `gh` install).
  - Supabase credentials (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`) needed for live DB/Auth/Storage/Realtime verification in Phase 2+.

## Phase 2: Database Schema, RLS, Auth & Core UI Shell (`v0.2.0`) — ✅ Complete
- **Done:**
  - `/supabase/migrations/0001_initial_schema.sql`, `0002_rls_policies.sql`, `0003_seed_priority_config.sql`: all 10 tables, PostGIS GIST & pgvector HNSW indexes, `set_coarse_location()` trigger, `public_reports_view`, `prevent_profile_privilege_escalation()` trigger, RLS on all tables, and `report-images` storage policies.
  - `/backend/`: Flask app factory (`create_app`), Pydantic settings & `ErrorResponse`, `X-Request-ID` middleware, rate limiter, Supabase JWT/RBAC (`require_auth`, `require_role`), `GET /api/health`, and 10 pytest tests.
  - `/frontend/`: React + Vite + TypeScript PWA (`vite-plugin-pwa` generating `sw.js` & `manifest.webmanifest`), `EN` / `বাংলা` i18n (83 keys each), Supabase Auth context, accessible mobile-first layout, and 4 Vitest tests.
- **Verified:**
  - Reviewer/Fixer caught & removed `user_metadata` role fallback in `frontend/src/context/AuthContext.tsx`.
  - Backend: `uv run ruff check .` (All checks passed), `uv run python -m pytest -v` (10 passed).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm test -- --run` (4 passed), `npm run build` (PWA SW + manifest generated).
- **Known Issues / Pending Inputs:**
  - SQL migrations reviewed statically; live `psql`/Supabase execution awaits `SUPABASE_DB_URL`.

## Phase 3: Reporting Flow, Storage & AI Triage Pipeline (`v0.3.0`) — ✅ Complete
- **Done:**
  - `/supabase/migrations/0004_duplicate_rpc.sql`: `find_duplicate_candidates` combining `pgvector` cosine similarity + PostGIS `ST_DWithin` + time window, restricted to `service_role`.
  - `/backend/`: Lazy-loaded `AITriageService` (YOLOv8n + CLIP ViT-B/32) with `degraded_manual_triage` fallback, magic-byte image validation (`<= 1 MB`), priority scorer $S_{ij}$, `SupabaseClient`, `POST /api/triage`, and `POST /api/reports`.
  - `/frontend/`: Client-side image compression (`<= 1 MB`), Web Speech API (`bn-BD`/`en-US`) voice input, `localStorage` offline report queue + sync, and accessible `ReportPage` with `"AI suggestion"` badges.
- **Verified:**
  - Reviewer/Fixer Agent signed off on Phase 3.
  - Backend: `uv run --no-sync ruff check .` (All checks passed), `uv run --no-sync python -m pytest -v` (27 passed).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm test -- --run` (12 passed across 2 files), `npm run build` (PWA SW generated).

## Phase 4: Geospatial Map, Volunteer Coordination & Dispatch (`v0.4.0`) — ✅ Complete
- **Done:**
  - `/supabase/migrations/0006_nearby_and_dispatch_rpcs.sql`: `get_nearby_reports` (PostGIS `ST_DWithin` + priority score $S_{ij}$ from `priority_config`) and `accept_report_atomic` (`FOR UPDATE` row lock + assignment + `status_history`).
  - `/backend/`: `GET /api/reports` (coarse public view), `GET /api/reports/nearby` (verified rescuer ranked), `GET /api/reports/:id` (role/owner-gated exact coords), `POST /api/reports/:id/accept`, `POST /api/volunteers/register`, `PATCH /api/admin/volunteers/:id/verify`, and rate-limited cached Nominatim `GET /api/geocode/reverse`.
  - `/frontend/`: `LeafletMap` (XSS-escaped popups + pin-picker), `MapPage` (coarse public map + status filters + privacy notice), `ReportPage` (Leaflet pin-picker + reverse geocode), and `VolunteerDashboardPage` (registration + ranked nearby queue + Accept Rescue).
- **Verified:**
  - Reviewer/Fixer Agent signed off on Phase 4.
  - Backend: `uv run --no-sync ruff check .` (All checks passed), `uv run --no-sync python -m pytest -v` (39 passed).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm test -- --run` (23 passed across 3 files), `npm run build` (PWA SW generated).

## Phase 5: Live Status Tracking, Human-in-the-Loop & QA Suite (`v0.5.0`) — ✅ Complete
- **Done:**
  - `/supabase/migrations/0007_status_and_hitl_rpcs.sql`: `update_report_status_atomic` (terminal state guard, `rescue_assignments.completed_at`, `status_history`, `notifications`), `confirm_duplicate_atomic` (`merge`/`unmerge`), and idempotent `supabase_realtime` publication.
  - `/backend/`: `PATCH /api/reports/:id/status`, `POST /api/reports/:id/ai-feedback`, `POST /api/duplicates/:id/confirm`, and `tests/locustfile.py`.
  - `/frontend/`: `useRealtimeReports` hook (`MapPage` & `ReportPage`), `VolunteerDashboardPage` status progression + AI override + duplicate merge/unmerge controls, `playwright.config.ts` & `e2e/rescue-flow.spec.ts`, and `vitest.config.ts` `e2e/` exclusion.
  - `/docs/SECURITY_AUDIT.md`: Full security & secrets audit.
- **Verified:**
  - Reviewer/Fixer Agent signed off on Phase 5.
  - Backend: `uv run --no-sync ruff check .` (All checks passed), `uv run --no-sync python -m pytest -v` (43 passed), `locustfile.py` compiled cleanly.
  - Frontend: `npm run lint`, `npm run typecheck`, `npm test -- --run` (29 passed across 4 files), `npx playwright test --list` (1 E2E spec discovered), `npm run build` (PWA SW generated).

## Phase 6: Evaluation, Deployment & Final Documentation (`v1.0.0`) — ✅ Complete
- **Done:**
  - `/evaluation/`: `DATASET_README.md`, `evaluate.py` (macro-F1 vs no-AI baseline, duplicate P/R/F1, FIFO vs $S_{ij}$ dispatch simulation), `sus_score.py`, `test_evaluation.py` (12 tests), `docs/SUS_QUESTIONNAIRE.md`, and `docs/EVALUATION.md`.
  - DevOps & Cloud Configs: `backend/Dockerfile`, `backend/.dockerignore`, `docker-compose.yml`, `render.yaml`, `frontend/vercel.json`, `.github/workflows/deploy.yml`, and `docs/DEPLOYMENT.md`.
  - Final Docs: `README.md`, `docs/USER_GUIDE.md`, `docs/DEMO_SCRIPT.md`, and `docs/FINAL_REPORT_SUMMARY.md`.
- **Verified:**
  - `uv run --no-sync python ../evaluation/evaluate.py --demo` (AI Macro-F1 `0.8473` vs baseline `0.1429`; Duplicate F1 `0.8333`; Median acceptance `15.01 min` vs FIFO `35.93 min`).
  - `uv run --no-sync python ../evaluation/sus_score.py --demo` (Mean SUS `82.19 / 100`).
  - `uv run --no-sync python -m pytest ../evaluation/test_evaluation.py -v` (12 passed).
  - YAML/JSON validation passed for `render.yaml`, `docker-compose.yml`, `deploy.yml`, and `frontend/vercel.json`.
- **Pending User Action (Live Cloud Hosting):**
  - Push `/supabase/migrations/0001`–`0007` to live Supabase and add secrets to Render + Vercel (`docs/DEPLOYMENT.md`) for live public URLs.
