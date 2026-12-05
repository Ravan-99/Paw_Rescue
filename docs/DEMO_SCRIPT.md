# PawRescue — 5-Minute Live Demo & Viva Script

**Target Duration:** 5 minutes  
**Presenter Setup:**
- Backend running on `http://localhost:5000` (`uv run flask --app app:create_app run --port 5000`)
- Frontend running on `http://localhost:5173` (`npm run dev`)
- Two browser sessions (or normal + incognito window):
  - **Window A (Citizen):** Public / Citizen user on `/report` and `/map`
  - **Window B (Verified Volunteer):** Signed in as a verified volunteer on `/volunteer`

---

## Minute 0:00 – 0:45 | Introduction & Architecture Overview
- **Talking Point:**
  > "PawRescue is an offline-first Progressive Web App for street animal rescue, built for CSE-472 Cloud Computing (Group 7). It uses React + Vite on the frontend, a Python 3.12 Flask REST API for validation, AI triage, and geospatial dispatch, and Supabase PostgreSQL with PostGIS, `pgvector`, Row Level Security, Storage, and Realtime."
- **Highlight:** Briefly show the Home page (`/`) and toggle **EN $\leftrightarrow$ বাংলা** in the header to demonstrate bilingual support.

---

## Minute 0:45 – 2:00 | Citizen Report + Client Compression + Voice + AI Suggestion
- **Action (Window A — Citizen on `/report`):**
  1. Upload a street dog/cat photo. Point out the **Original vs. Compressed ($\le 1\text{ MB}$)** readout.
  2. Select condition **Injured**.
  3. Click **Voice Input** (or type a quick landmark note) to demonstrate `bn-BD` / `en-US` Web Speech API support.
  4. Click **Use My GPS** (or click the Leaflet map pin-picker) to set coordinates and auto-fill the landmark via Nominatim reverse-geocoding.
  5. Click **Submit Rescue Report**.
- **Talking Point:**
  > "The Flask API validates the image's magic bytes and MIME type, runs lazy-loaded YOLOv8n + CLIP ViT-B/32, and returns an **AI suggestion** card with species, severity, and confidence. Notice the disclaimer: AI is advisory only—if AI fails or times out, the report still saves into manual triage."

---

## Minute 2:00 – 2:45 | Privacy-by-Construction on the Public Map
- **Action (Window A — Citizen on `/map`):**
  1. Navigate to **Live Map** (`/map`).
  2. Point out the newly submitted report marker and the privacy notice banner.
- **Talking Point:**
  > "On the public map, `GET /api/reports` queries `public_reports_view`, which snaps coordinates to a ~300–500 m coarse grid with deterministic jitter and never selects reporter contact details. This protects both the animal and the reporter's privacy."

---

## Minute 2:45 – 3:45 | Volunteer Ranked Dashboard ($S_{ij}$) & Atomic Accept
- **Action (Window B — Verified Volunteer on `/volunteer`):**
  1. Click **Load Nearby Cases** (`GET /api/reports/nearby`).
  2. Point out the **exact coordinates** on the volunteer map and the **Priority Score ($S_{ij}$)** ranking.
  3. Click **Accept Rescue** on the new case.
- **Talking Point:**
  > "Only verified volunteers passing both JWT `app_metadata.role` and a live database `profiles.is_verified` check can access exact coordinates. Cases are ranked by $S_{ij} = \alpha \cdot \text{severity} + \beta \cdot \ln(1 + \text{wait}) + \gamma \cdot \exp(-d/\tau)$. Clicking Accept Rescue executes `accept_report_atomic` with a PostgreSQL `FOR UPDATE` row lock to prevent race conditions."

---

## Minute 3:45 – 4:30 | Live Status Progression (`In Progress` $\rightarrow$ `Rescued`)
- **Action (Window B $\rightarrow$ Window A):**
  1. In **Window B**, add an optional status note (e.g., *"Volunteer on site, animal stabilized"*) and click **In Progress**, then **Rescued**.
  2. Point to **Window A** (`/map` or `/report` Latest Report Status) updating live without a page refresh.
- **Talking Point:**
  > "Every status transition is validated by `update_report_status_atomic`, logged to `status_history`, and pushed to connected clients via Supabase Realtime."

---

## Minute 4:30 – 5:00 | Human-in-the-Loop AI Override & Wrap-Up
- **Action (Window B — Volunteer):**
  1. Click **Override / Confirm AI** on a case, adjust **Severity** or **Species**, and click **Save Human Override** (`POST /api/reports/:id/ai-feedback`).
  2. Mention **Potential Duplicate Reports** (`Merge` / `Unmerge` via `pgvector` + PostGIS).
- **Closing Talking Point:**
  > "Human corrections are persisted in `ai_feedback` for continuous evaluation against our no-AI baseline. All 43 backend pytest tests, 29 frontend Vitest tests, security/RLS checks, and Playwright/Locust harnesses are passing and ready for evaluation."
