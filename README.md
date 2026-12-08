# PawRescue — Street Animal Rescue & Triage PWA

**Course:** CSE-472 Cloud Computing (Group 7)  
**Version:** `1.6.0`

PawRescue is an installable, offline-first Progressive Web App (PWA) backed by a Python Flask REST API and Supabase (PostgreSQL + PostGIS + Auth + Storage + Realtime). It connects citizens who spot injured, sick, or abandoned street animals with nearby verified volunteers and rescue organizations.

---

## Problem & Solution

- **Problem:** Street animals in distress frequently go untreated because citizens lack a low-friction reporting channel, duplicate reports waste scarce volunteer time, and responders lack a principled way to triage cases by urgency and proximity.
- **Solution:**
  - **Role-Based App Flow:** First-visit mobile-first Welcome splash (`/` → `/welcome`) leads into role-specific homes for **Citizens** (`/home`, `/report` 4-step wizard, `/track/:id`, `/my-reports`), **Volunteers** (`/volunteer` on-duty toggle + live alerts, `/cases/:id`, `/my-cases`, `/map`), and **Admins** (`/admin` verification queue & live overview).
  - **Privacy by Construction:** Public map views (`GET /api/reports`) expose only a ~300–500 m coarse location (`coarse_location`) and never expose reporter contact information. Exact coordinates are restricted to verified volunteers, organizations, and admins via PostgreSQL Row Level Security (RLS) and backend checks.
  - **Advisory Gemini AI Rescue Brief:** Backend-only Gemini Vision API (`google-genai`, configurable `GEMINI_MODEL`, default `gemini-3.8-flash`) generates a structured **`AIRescueBrief`** (`"AI suggestion"`, equipment checklist, EN+BN summary, confidence), with graceful fallback (`"AI unavailable - manual triage"`) if `GEMINI_API_KEY` is missing or the call fails.
  - **Duplicate Detection v1 & Priority Ranking:** PostGIS `ST_DWithin` (150 m) + time window (6 h) + same species flags candidate duplicates, while nearby cases are ranked for on-duty verified responders using the priority score $S_{ij} = \alpha \cdot \text{severity} + \beta \cdot \ln(1 + \text{waiting\_hours}) + \gamma \cdot \exp(-\text{distance\_km} / \tau)$.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Framer Motion, `vite-plugin-pwa`, Leaflet + OpenStreetMap, `i18next` (`en`, `bn`), Web Speech API |
| **Backend** | Python 3.12, Flask 3 (app factory + blueprints), Pydantic v2, Flask-Limiter, PyJWT (JWKS/HS256), `uv` |
| **AI Triage** | Google Gemini Vision API (`google-genai`, `gemini-3.8-flash` default, structured JSON), Pillow |
| **Database & Cloud** | Supabase PostgreSQL 15+, PostGIS (`geography(Point, 4326)`), RLS, Auth, Storage, Realtime |
| **QA & Load Testing** | `pytest`, `ruff`, Vitest + Testing Library, Playwright E2E, Locust |

---

## Quick Start (Local Development)

### Prerequisites
- Python 3.12+ and [`uv`](https://docs.astral.sh/uv/)
- Node.js 20+ and `npm`
- A free [Supabase](https://supabase.com) project
- *(Optional)* A [Google AI Studio](https://aistudio.google.com/apikey) `GEMINI_API_KEY` (without it, reports still submit using manual triage fallback)

### 1. Environment Configuration
Copy `.env.example` to `backend/.env` and `frontend/.env.local` and fill in your keys:
- **Supabase (`Project Settings -> API Keys`):**
  - `backend/.env`: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, plus optional `GEMINI_API_KEY`, `ORS_API_KEY`, `ROUTING_CACHE_TTL_SECONDS=60`
  - `frontend/.env.local`: `VITE_API_BASE_URL=http://127.0.0.1:5000`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, plus optional `VITE_CARTO_API_KEY`, `VITE_ENABLE_SIMULATOR=true` (dev/demo only)

### 2. Database Setup (Supabase SQL Editor)
1. Open **SQL Editor** in your Supabase Dashboard and run [supabase/setup_all.sql](supabase/setup_all.sql) (combines migrations `0001`–`0010` idempotently).
2. *(Optional)* Run [supabase/seed.sql](supabase/seed.sql) to insert `[Demo]` Dhaka cases and see the SQL snippet for promoting a test `admin` or verified `volunteer`.

### 3. Start Backend (`uv` + Flask, Terminal 1)

**Windows (PowerShell):**
```powershell
cd backend
uv sync --group dev
uv run flask --app "app:create_app()" run --host 127.0.0.1 --port 5000
```

**macOS / Linux (bash):**
```bash
cd backend
uv sync --group dev
uv run flask --app "app:create_app()" run --host 127.0.0.1 --port 5000
```
Health check: `GET http://127.0.0.1:5000/api/health`

### 4. Start Frontend (`npm` + Vite PWA, Terminal 2)

**Windows (PowerShell) / macOS / Linux:**
```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```
Open `http://127.0.0.1:5173`.

---

## Testing & Verification Commands

### Backend (`backend/`)
```bash
uv run ruff check .
uv run python -m pytest -v
```

### Frontend (`frontend/`)
```bash
npm run lint
npm run typecheck
npm test -- --run
npm run build
```

### End-to-End (Playwright, `frontend/`)
```bash
npx playwright install chromium
npx playwright test
```

### Load Testing (Locust, `backend/`)
```bash
uv run locust -f tests/locustfile.py --host http://127.0.0.1:5000
```

---

## Live Volunteer Tracking, Privacy & DEV Simulator

- **Privacy & Data Retention:** Live volunteer GPS coordinates are shared **only** while a rescue case is `Accepted` or `In Progress` and **only** with the case's reporter, the assigned volunteer, and admins via private Supabase Realtime channels (`case:{id}` with RLS) and `GET /api/reports/<id>/live-state`. Only the single latest position row (`public.volunteer_live_location`) is persisted—never a full movement history—and a database trigger + backend status handler automatically delete that row when a case transitions to `Rescued`, `Cancelled`, or back to `Pending`. Public maps (`GET /api/reports`, `/map`) never expose volunteer live coordinates or reporter phone numbers.
- **Browser Foreground Limitation:** Web browsers throttle `navigator.geolocation.watchPosition` when a tab is hidden or the device locks. PawRescue requests Screen Wake Lock (`navigator.wakeLock`) during active navigation and warns the volunteer to keep the app open in the foreground.
- **DEV / Demo Volunteer Simulator:** Available strictly in local dev (`import.meta.env.DEV`) or when `VITE_ENABLE_SIMULATOR=true` inside an assigned volunteer's `/cases/:id` navigation view (never rendered in normal production builds). Choose a transport mode (`walking`, `bike`, `car`, `rickshaw`), speed preset (`20`–`60` km/h, `1x`/`2x`/`5x`), and scenario (`Normal trip`, `GPS dropout`, `Connection loss & reconnect`, `Route deviation`, `Instant arrival`) to replay real backend + Realtime Broadcast updates.

## Future Work
- **Native Background Location & Geofencing:** Build a native Capacitor/mobile background location service for reliable locked-screen tracking beyond browser PWA limits.
- **Turn-by-Turn Voice Guidance & Automated Re-dispatch:** In-app spoken navigation and automatic reassignment alerts when a responder becomes unresponsive.
- **Custom-Trained Local Models:** Fine-tune lightweight vision detectors (e.g., YOLO/MobileNet) on labelled Dhaka street-animal rescue datasets for domain-specific species & injury accuracy.
- **Offline On-Device Inference:** Run quantized TFLite/ONNX models directly inside the PWA for triage without cellular connectivity.
- **Multi-Channel Notifications:** Add SMS (e.g., Twilio/local gateway) and Web Push notifications for off-app rescue alerts.
- **Organization Accounts:** Multi-responder organization dispatch, shift scheduling, and shelter capacity tracking.

---

## Documentation Index

- [Live Tracking Architecture & Design](docs/LIVE_TRACKING_DESIGN.md)
- [Navigation & Target Flow](docs/NAVIGATION_FLOW.md)
- [Principal Code Audit Report](docs/AUDIT_REPORT.md)
- [AI Demo & Privacy Note](docs/AI_DEMO.md)
- [Manual Live Smoke Test](docs/SMOKE_TEST.md)
- [System Architecture](docs/architecture.md)
- [OpenAPI 3.1 Specification](docs/api/openapi.yaml)
- [User Guide (Citizen, Volunteer & Admin)](docs/USER_GUIDE.md)
- [5-Minute Live Demo & Viva Script](docs/DEMO_SCRIPT.md)
- [Final Academic Report Summary](docs/FINAL_REPORT_SUMMARY.md)
- [Security Audit Report](docs/SECURITY_AUDIT.md)
- [Architecture Decision Records (ADRs)](docs/decisions/ADR-006-flow-and-gemini-triage.md)
