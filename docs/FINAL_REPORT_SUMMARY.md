# PawRescue — Final Academic Project Report Summary

**Project:** PawRescue — Offline-First Street Animal Rescue & Triage PWA  
**Course:** CSE-472 Cloud Computing (Group 7)  
**Date:** 2026-12-05

---

## 1. Executive Summary

PawRescue addresses three operational bottlenecks in urban street animal rescue: high reporting friction for citizens, duplicate alerts that waste volunteer capacity, and unprioritized case queues. The system combines an offline-first React Progressive Web App (PWA), a Python 3.12 Flask REST API with lazy-loaded computer vision triage, and a Supabase cloud backend (PostgreSQL + PostGIS + `pgvector` + Auth + Storage + Realtime).

---

## 2. Cloud Architecture

As documented in [architecture.md](architecture.md) and ADRs (`ADR-001` through `ADR-004`), PawRescue follows a three-tier cloud architecture:
1. **Client Tier (React + Vite PWA):**
   - Bilingual UI (`EN` / `বাংলা`) with Web Speech API (`en-US`, `bn-BD`) voice input (`useVoiceInput`).
   - Client-side canvas image compression ($\le 1\text{ MB}$) in `frontend/src/lib/imageCompression.ts`.
   - `localStorage` offline report queue (`pawrescue_offline_reports_v1`) with automatic online sync (`offlineQueue.ts`).
2. **Application Tier (Flask REST API):**
   - Blueprint-modular REST API (`/api/health`, `/api/triage`, `/api/reports`, `/api/reports/nearby`, `/api/reports/:id/accept`, `/api/reports/:id/status`, `/api/reports/:id/ai-feedback`, `/api/volunteers/register`, `/api/admin/volunteers/:id/verify`, `/api/duplicates/:id/confirm`, `/api/geocode/reverse`).
   - Pydantic v2 request/response validation, `X-Request-ID` correlation, and `Flask-Limiter` rate limiting (200/min default; 30/min + 1-hour cache on Nominatim reverse-geocode).
3. **Data & Realtime Tier (Supabase Cloud):**
   - PostgreSQL with PostGIS (`geography(Point, 4326)`) and `pgvector` (`vector(512)` with HNSW index).
   - 10 normalized tables with versioned migrations (`0001`–`0007`), atomic PL/pgSQL RPCs, Supabase Auth, `report-images` Storage bucket, and `supabase_realtime` publication.

---

## 3. Privacy-by-Construction (RLS + Coarse Location)

Reporter and animal safety are enforced at both the database and API layers ([SECURITY_AUDIT.md](SECURITY_AUDIT.md)):
- **Coarse Public Location:** Database trigger `trg_reports_set_coarse_location` (`0001_initial_schema.sql`) snaps exact coordinates to a `0.004`-degree (~400 m) grid with deterministic jitter into `coarse_location`.
- **Restricted Public View:** `public.public_reports_view` exposes only `coarse_location` and excludes `location`, `reporter_id`, and contact fields. `anon` has no direct `SELECT` grant on `public.reports`.
- **Dual-Layer Rescuer Verification:** Access to `GET /api/reports/nearby`, `POST /api/reports/:id/accept`, and exact coordinates on `GET /api/reports/:id` requires both a valid JWT `app_metadata.role` (`volunteer`, `organization`, or `admin`) and a live database check (`profiles.is_verified = true`).
- **Privilege Escalation Prevention:** Trigger `trg_profiles_prevent_escalation` blocks non-admin updates to `profiles.role` or `profiles.is_verified`.

---

## 4. Human-in-the-Loop AI & Duplicate Detection

- **Advisory AI Triage (`backend/app/services/ai_triage.py`):**
  - Lazy-loads **YOLOv8n** (animal presence and species) and **CLIP ViT-B/32** (zero-shot condition/severity estimation in `[0, 1]` and 512-d image embeddings) to fit free-tier CPU/RAM constraints.
  - All outputs are tagged `"AI suggestion"`; if AI models are disabled, fail, or time out, reports still persist cleanly under `degraded_manual_triage`.
- **Duplicate Detection (`0004_duplicate_rpc.sql`):**
  - `find_duplicate_candidates` combines `pgvector` cosine similarity ($\ge 0.88$ default) with PostGIS `ST_DWithin` ($\le 500\text{ m}$) within a configurable time window ($48\text{ h}$), writing candidate pairs to `duplicate_links`.
- **Human Authority (`ai_feedback` & `confirm_duplicate_atomic`):**
  - Verified volunteers can override/confirm AI species, condition, or severity (`POST /api/reports/:id/ai-feedback`) and merge/unmerge duplicate reports (`POST /api/duplicates/:id/confirm`).

---

## 5. Priority Scoring Formula ($S_{ij}$)

Nearby rescue cases returned by `GET /api/reports/nearby` (`get_nearby_reports` RPC in `0006_nearby_and_dispatch_rpcs.sql`) are ranked in descending order by:

$$S_{ij} = \alpha \cdot \text{severity}_i + \beta \cdot \ln(1 + \text{waiting\_time\_hours}_i) + \gamma \cdot \exp\left(-\frac{\text{distance}_{ij}}{\tau}\right)$$

Where:
- $\text{severity}_i \in [0, 1]$ is the report's severity score (AI-suggested or human-overridden).
- $\text{waiting\_time\_hours}_i$ is the elapsed time since `created_at`.
- $\text{distance}_{ij}$ is the geodesic distance (km) from volunteer $j$ to report $i$ computed via PostGIS `ST_Distance`.
- Weights are configurable in the `priority_config` table (seeded in `0003_seed_priority_config.sql` with $\alpha = 0.50, \beta = 0.30, \gamma = 0.20, \tau = 5.0\text{ km}$).

---

## 6. QA, Security Verification & Evaluation Readiness

| Verification Area | Tool / Artifact | Status |
|---|---|---|
| **Backend Linting & Tests** | `ruff check .`, `pytest -v` (`backend/tests/`) | 43 tests passing (auth, health, triage, reports, dispatch, HITL status) |
| **Frontend Lint, Types & Unit Tests** | `eslint`, `tsc --noEmit`, `vitest` (`frontend/src/`) | 29 tests passing across 4 test files; PWA SW & manifest build cleanly |
| **End-to-End Flow** | Playwright (`frontend/e2e/rescue-flow.spec.ts`) | Discovered and ready for browser execution (`npx playwright test`) |
| **Load Testing Harness** | Locust (`backend/tests/locustfile.py`) | Compiled and ready for throughput/latency benchmarking |
| **Security & Secrets Audit** | [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | RLS on all 10 tables, magic-byte/MIME/1 MB checks, IDOR guard, XSS escaping, 0 leaked secrets |

**Next Steps for Live Evaluation:**
- Apply `supabase/migrations/0001`–`0007` to the live Supabase project and deploy the backend (Docker/Render/Fly.io) and frontend (Vercel/Netlify).
- Run Locust load benchmarks against the deployed API and record Macro-F1 (AI vs. no-AI baseline), duplicate precision/recall, median report-to-acceptance time, and SUS usability scores.
