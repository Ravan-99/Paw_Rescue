---
milestone: PawRescue v1.0 (25-Day Plan)
version: 0.1.0
updated: 2026-12-05T18:45:00+06:00
---

# Roadmap

> **Current Phase:** 1 - Design, Architecture & Repo Scaffold
> **Status:** executing

## Must-Haves (from SPEC)
- [ ] Monorepo scaffold, OpenAPI 3.1 contract, Mermaid architecture, ADRs, CI & CodeRabbit config
- [ ] Supabase PostgreSQL + PostGIS + pgvector schema with strict RLS
- [ ] Flask REST API with Auth, rate limiting, lazy-loaded YOLO + CLIP triage, and graceful fallback
- [ ] React Vite PWA (English/Bangla, voice input, image compression, offline queue, Leaflet map)
- [ ] Full test suite (pytest, Vitest, Playwright E2E, Locust/k6 load test, security audit)
- [ ] Evaluation metrics, SUS scoring, and live cloud deployment

---

## Phases

### Phase 1: Design, Architecture & Repo Scaffold (Days 1–4, `v0.1`)
**Status:** ✅ Complete
**Objective:** Establish monorepo structure, shared OpenAPI contract, ADRs, Mermaid architecture, CI/CD skeleton, `.coderabbit.yaml`, and PR/issue templates.
**Requirements:** Foundation for REQ-01..REQ-10

**Tasks:**
- [x] Task 1.1: Initialize GSD `.gsd/SPEC.md`, `.gsd/ROADMAP.md`, `.gsd/STATE.md`, and `/docs/PROGRESS.md`
- [x] Task 1.2: Create monorepo scaffold (`/frontend`, `/backend`, `/supabase`, `/docs`, `/.github`), `.gitignore`, `.env.example`
- [x] Task 1.3: Author OpenAPI 3.1 contract in `/docs/api/openapi.yaml`
- [x] Task 1.4: Write Mermaid architecture diagram & ADRs (`/docs/decisions/ADR-001` to `ADR-004`)
- [x] Task 1.5: Configure `.coderabbit.yaml`, PR/issue templates, and GitHub Actions CI skeleton

---

### Phase 2: Database Schema, RLS, Auth & Core UI Shell (Days 5–8, `v0.2`)
**Status:** ✅ Complete
**Objective:** Deploy Supabase PostGIS/pgvector schema + RLS policies, Flask app factory + auth middleware, and React PWA shell with English/Bangla i18n.
**Depends on:** Phase 1

**Tasks:**
- [x] Task 2.1: Write Supabase SQL migrations (`profiles`, `organizations`, `reports`, `report_images`, `status_history`, `rescue_assignments`, `ai_feedback`, `duplicate_links`, `priority_config`, `notifications`), GIST & HNSW/IVFFlat indexes, coarse location view/function, and RLS policies
- [x] Task 2.2: Implement Flask app factory, config, Pydantic error/response envelopes, request IDs, rate limiting, `/api/health`, and Supabase JWT/role verification
- [x] Task 2.3: Scaffold React + Vite PWA shell, `i18next` (`en`/`bn`), Supabase Auth login/signup, and responsive mobile-first layout

---

### Phase 3: Reporting Flow, Storage & AI Triage Pipeline (Days 9–13, `v0.3`)
**Status:** ✅ Complete
**Objective:** End-to-end citizen reporting with client-side image compression, voice input, Supabase Storage, lazy-loaded YOLO + CLIP triage, duplicate detection, and offline PWA queue.
**Depends on:** Phase 2

**Tasks:**
- [x] Task 3.1: Frontend reporting form (client-side compression `<= 1 MB`, Web Speech API `bn-BD`/`en-US`, offline IndexedDB queue + background sync)
- [x] Task 3.2: Backend AI triage service (lazy-loaded `ultralytics` YOLO + `open_clip` `ViT-B/32`, confidence scores, `"AI suggestion"` metadata, graceful fallback)
- [x] Task 3.3: `POST /api/reports`, `POST /api/triage`, and duplicate detection query (`pgvector` cosine similarity + PostGIS geo-radius + configurable time window)

---

### Phase 4: Geospatial Map, Volunteer Coordination & Dispatch (Days 14–17, `v0.4`)
**Status:** ✅ Complete
**Objective:** Public coarse Leaflet map, Nominatim reverse geocoding, volunteer/org verification, PostGIS `ST_DWithin` nearby ranked dashboard ($S_{ij}$), and case acceptance.
**Depends on:** Phase 3

**Tasks:**
- [x] Task 4.1: Public Leaflet map (`GET /api/reports` coarse 300–500 m) + rate-limited Nominatim reverse geocoding proxy/service
- [x] Task 4.2: Volunteer/organization registration & admin verification endpoints + `GET /api/reports/nearby` ranked by $S_{ij}$
- [x] Task 4.3: Volunteer dashboard UI & `POST /api/reports/:id/accept`

---

### Phase 5: Live Status Tracking, Human-in-the-Loop & QA Suite (Days 18–21, `v0.5`)
**Status:** ✅ Complete
**Objective:** Realtime status tracking, human-in-the-loop AI overrides & duplicate merge/unmerge, and comprehensive automated testing & security audit.
**Depends on:** Phase 4

**Tasks:**
- [x] Task 5.1: `PATCH /api/reports/:id/status`, `status_history` audit trail, and Supabase Realtime live updates on reporter & volunteer views
- [x] Task 5.2: `POST /api/reports/:id/ai-feedback` and `POST /api/duplicates/:id/confirm` (merge/unmerge)
- [x] Task 5.3: Full QA & Security gates: pytest integration, Vitest, Playwright E2E (`report -> accept -> rescued`), Locust/k6 load test, and security audit

---

### Phase 6: Evaluation, Deployment & Final Documentation (Days 22–25, `v1.0`)
**Status:** ✅ Complete
**Objective:** Run quantitative AI & system evaluation, deploy frontend & backend to cloud free tiers, and finalize documentation, demo script, and report summary.
**Depends on:** Phase 5

**Tasks:**
- [x] Task 6.1: Evaluation scripts & results (macro-F1 vs no-AI baseline, duplicate P/R, median report-to-acceptance time, SUS form & scoring script)
- [x] Task 6.2: Production Dockerfile, deploy Flask backend (Render/Railway/Fly.io) and React PWA (Vercel/Netlify), live smoke test
- [x] Task 6.3: Final README, setup guide, user guide, demo script, and final project report summary

---

## Progress Summary

| Phase | Status | Tasks | Tag |
|-------|--------|-------|-----|
| 1. Design & Scaffold | ✅ Complete | 5/5 | `v0.1.0` |
| 2. DB, Auth & UI Shell | ✅ Complete | 3/3 | `v0.2.0` |
| 3. Reporting & AI Triage | ✅ Complete | 3/3 | `v0.3.0` |
| 4. Map & Volunteer Dispatch | ✅ Complete | 3/3 | `v0.4.0` |
| 5. Realtime, HITL & QA | ✅ Complete | 3/3 | `v0.5.0` |
| 6. Eval & Deployment | ✅ Complete | 3/3 | `v1.0.0` |

---

### Milestone v2.0: Award-Quality Yellow/Black Frontend Redesign
**Status:** 🔄 Executing
**Objective:** Rebuild the PawRescue frontend to match the Triply-inspired yellow/black (`#FFD60A` / `#0F0F0F`) mobile-first design system with Tailwind CSS, Framer Motion, TanStack Query, Zustand, and full Ralph Loop visual verification.

**Tasks:**
- [x] Task 2.0.1: Design Tokens (`src/design/tokens.ts`), Tailwind v4 theme, and Signature Component Library + `/design` showcase route
- [ ] Task 2.0.2: Landing Page & Mobile Welcome/Onboarding screen (EN/BN, Light/Dark, 375/768/1440px)
- [ ] Task 2.0.3: Citizen Report Wizard (4-step camera-first flow, voice waveform, AI review, confetti) + Tracking & My Reports
- [ ] Task 2.0.4: Volunteer Home (CaseCard stack + SlideToAccept), Dark Live Map (yellow route + bottom sheet), & Case Detail Drawer (AI override + duplicate merge)
- [ ] Task 2.0.5: Auth (split desktop / mobile) & Admin Verification Table + Flagged/Duplicate Review
- [ ] Task 2.0.6: PWA/Offline polish, Settings, 404/ErrorBoundary, Lighthouse >= 85 / A11y >= 95, Playwright E2E, & README attributions
