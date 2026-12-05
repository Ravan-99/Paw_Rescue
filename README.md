# PawRescue — Street Animal Rescue & Triage PWA

**Course:** CSE-472 Cloud Computing (Group 7)  
**Version:** `0.5.0`

PawRescue is an installable, offline-first Progressive Web App (PWA) backed by a Python Flask REST API and Supabase (PostgreSQL + PostGIS + `pgvector` + Auth + Storage + Realtime). It connects citizens who spot injured, sick, or abandoned street animals with nearby verified volunteers and rescue organizations.

---

## Problem & Solution

- **Problem:** Street animals in distress frequently go untreated because citizens lack a low-friction reporting channel, duplicate reports waste scarce volunteer time, and responders lack a principled way to triage cases by urgency and proximity.
- **Solution:**
  - **Low-Friction Reporting:** Citizens submit a photo (client-compressed to $\le 1\text{ MB}$), GPS/map pin, and text or Bangla/English voice notes—even offline, with automatic sync on reconnect.
  - **Privacy by Construction:** Public map views (`GET /api/reports`) expose only a ~300–500 m coarse location (`coarse_location`) and never expose reporter contact information. Exact coordinates are restricted to verified volunteers, organizations, and admins via PostgreSQL Row Level Security (RLS) and backend checks.
  - **Advisory AI Triage:** Lazy-loaded YOLOv8n (animal presence/species) and CLIP ViT-B/32 (condition/severity estimation + 512-d image embeddings) pre-triage reports as **`"AI suggestion"`** only, with graceful fallback to manual triage if AI is unavailable.
  - **Duplicate Detection & Priority Ranking:** `pgvector` cosine similarity + PostGIS `ST_DWithin` flag candidate duplicates, while nearby cases are ranked for responders using the priority score $S_{ij}$.

---

## Core Features

- **Bilingual Offline-First PWA (`EN` / `বাংলা`):** React + Vite + `vite-plugin-pwa` with Service Worker, Web Speech API voice input (`bn-BD`, `en-US`), client-side image compression ($\le 1\text{ MB}$), and `localStorage` offline queue + auto-sync.
- **Geospatial & Privacy-Protected Map:** Leaflet + OpenStreetMap with coarse public pins (`~400 m` grid + deterministic jitter), status filtering, and rate-limited Nominatim reverse-geocoding.
- **Advisory AI Triage & Duplicate Matching:** YOLOv8n + CLIP ViT-B/32 zero-shot scoring, 512-d embeddings in `pgvector`, and `find_duplicate_candidates` RPC.
- **Priority Rescue Queue ($S_{ij}$):** PostGIS `ST_DWithin` nearby search ranked by severity, waiting time, and distance, with atomic `FOR UPDATE` case claiming (`Accept Rescue`).
- **Live Status Tracking & Human-in-the-Loop (HITL):** Real-time updates via Supabase Realtime (`Pending -> Accepted -> In Progress -> Rescued`), volunteer AI override/confirmation (`ai_feedback`), and duplicate `merge` / `unmerge` controls.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, `vite-plugin-pwa`, Leaflet + OpenStreetMap, `i18next` (`en`, `bn`), Web Speech API |
| **Backend** | Python 3.12, Flask 3 (app factory + blueprints), Pydantic v2, Flask-Limiter, PyJWT (JWKS/HS256), `uv` |
| **AI Triage** | `ultralytics` (YOLOv8n), `open-clip-torch` (CLIP ViT-B/32), Pillow (magic-byte + MIME validation) |
| **Database & Cloud** | Supabase PostgreSQL 15+, PostGIS (`geography(Point, 4326)`), `pgvector` (`vector(512)`), RLS, Auth, Storage, Realtime |
| **QA & Load Testing** | `pytest`, `ruff`, Vitest + Testing Library, Playwright E2E, Locust |

---

## Repository Structure

```text
Paw_rescue/
├── .env.example                 # Environment variable template
├── .github/workflows/ci.yml     # GitHub Actions CI pipeline
├── backend/                     # Python 3.12 Flask REST API + AI Triage
│   ├── app/
│   │   ├── __init__.py          # App factory, CORS, rate limiter, blueprints
│   │   ├── auth.py              # Supabase JWT & role verification
│   │   ├── config.py            # Pydantic settings
│   │   ├── routes/              # health, triage, reports, volunteers, geocode, duplicates
│   │   ├── schemas/             # Pydantic request/response models
│   │   └── services/            # ai_triage, image_validation, priority, supabase_client
│   ├── tests/                   # pytest suite + locustfile.py
│   └── pyproject.toml
├── frontend/                    # React + Vite + TypeScript PWA
│   ├── e2e/                     # Playwright E2E spec (rescue-flow.spec.ts)
│   ├── public/                  # PWA icons
│   ├── src/
│   │   ├── components/          # Layout, LeafletMap
│   │   ├── context/             # AuthContext
│   │   ├── hooks/               # useRealtimeReports, useVoiceInput
│   │   ├── i18n/                # en.json, bn.json
│   │   ├── lib/                 # api, imageCompression, offlineQueue, supabase
│   │   └── pages/               # HomePage, ReportPage, MapPage, VolunteerDashboardPage, AuthPage
│   ├── playwright.config.ts
│   ├── vitest.config.ts
│   └── package.json
├── supabase/
│   └── migrations/              # 0001..0007 SQL schema, RLS, triggers, RPCs, Realtime
└── docs/                        # Architecture, API spec, ADRs, guides, audits
```

---

## Local Quickstart

### 1. Environment Configuration
Copy `.env.example` to `.env` (and configure `backend/.env` / `frontend/.env` as needed) with your Supabase project credentials:
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`
- `VITE_API_BASE_URL=http://localhost:5000`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

### 2. Database Migrations (Supabase PostgreSQL)
Apply the ordered SQL migrations in `supabase/migrations/` against your Supabase project (via Supabase SQL Editor or `psql "$SUPABASE_DB_URL"`):
1. `0001_initial_schema.sql` — Extensions (`postgis`, `vector`), 10 tables, indexes, `set_coarse_location()` trigger, `public_reports_view`
2. `0002_rls_policies.sql` — Explicit `GRANT`s, RLS on all 10 tables, privilege escalation trigger, `report-images` storage bucket policies
3. `0003_seed_priority_config.sql` — Default priority weights ($\alpha=0.50, \beta=0.30, \gamma=0.20, \tau=5.0\text{ km}$)
4. `0004_duplicate_rpc.sql` — `find_duplicate_candidates` RPC
5. `0005_create_report_rpc.sql` — Atomic report + image + initial `Pending` status creation RPC
6. `0006_nearby_and_dispatch_rpcs.sql` — `get_nearby_reports` and `accept_report_atomic` RPCs
7. `0007_status_and_hitl_rpcs.sql` — `update_report_status_atomic`, `confirm_duplicate_atomic`, and `supabase_realtime` publication

### 3. Backend (`uv` + Flask)
```powershell
cd backend
uv sync --extra dev          # Add --extra ai to install ultralytics + open-clip-torch
uv run flask --app app:create_app run --port 5000 --debug
```
Health check: `GET http://localhost:5000/api/health`

### 4. Frontend (`npm` + Vite PWA)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

---

## Testing & Verification Commands

### Backend (`backend/`)
```powershell
uv run ruff check .
uv run python -m pytest -v
```

### Frontend (`frontend/`)
```powershell
npm run lint
npm run typecheck
npm test -- --run
npm run build
```

### End-to-End (Playwright, `frontend/`)
```powershell
npx playwright install chromium   # One-time browser install
npx playwright test
```

### Load Testing (Locust, `backend/`)
```powershell
# Against a running Flask API (optionally set PAWRESCUE_TEST_TOKEN="<supabase-jwt>")
uv run locust -f tests/locustfile.py --host http://localhost:5000
```

---

## Documentation Index

- [System Architecture](docs/architecture.md)
- [OpenAPI 3.1 Specification](docs/api/openapi.yaml)
- [User Guide (Citizen, Volunteer & Admin)](docs/USER_GUIDE.md)
- [5-Minute Live Demo & Viva Script](docs/DEMO_SCRIPT.md)
- [Final Academic Report Summary](docs/FINAL_REPORT_SUMMARY.md)
- [Security Audit Report](docs/SECURITY_AUDIT.md)
- [Build Progress Log](docs/PROGRESS.md)
- Architecture Decision Records (ADRs):
  - [ADR-001: Monorepo & Contracts](docs/decisions/ADR-001-monorepo-and-contracts.md)
  - [ADR-002: Lazy-Loaded CPU AI Triage](docs/decisions/ADR-002-lazy-loaded-cpu-ai-triage.md)
  - [ADR-003: Privacy, Coarse Location & RLS](docs/decisions/ADR-003-privacy-coarse-location-rls.md)
  - [ADR-004: Priority Score & Nominatim Policy](docs/decisions/ADR-004-priority-score-and-nominatim.md)
