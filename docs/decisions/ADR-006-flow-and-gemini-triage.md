# ADR-006: Coherent Role-Based Flows, Gemini Vision Triage, and PostGIS Duplicate Detection v1

- **Status:** Accepted (supersedes ADR-002's local YOLO/CLIP inference)
- **Date:** 2026-12-07
- **Context:** Audit and flow analysis (`/docs/AUDIT_REPORT.md`, `/docs/NAVIGATION_FLOW.md`) identified (1) disconnected screens with missing role guards, tracking/admin routes, and live volunteer alerts, (2) heavy/unused `ultralytics` + `open_clip` + `torch` dependencies failing on base setups, and (3) `pgvector` embedding coupling on duplicate detection.
- **Decisions:**
  1. **Signed-in Reporting (with Offline Queue):** Citizens sign in via Supabase Auth before online submission (`POST /api/reports` requires `@require_auth`) so `reporter_id`, `my-reports`, `storage_path` ownership, and Realtime status notifications tie cleanly to a verified user; offline reports queue locally and sync once signed in & online.
  2. **Gemini Vision API (`google-genai`, `gemini-3.8-flash` default):** Replace YOLO/CLIP/torch with the official `google-genai` SDK calling `GEMINI_MODEL` (configurable, default `gemini-3.8-flash`) with Pydantic `response_schema=AIRescueBrief`, timeout + 2 retries, HTTP 429 handling, and graceful fallback (`"AI unavailable - manual triage"`). `GEMINI_API_KEY` lives strictly in backend env.
  3. **Duplicate Detection v1 (PostGIS + Same Species):** Match candidate duplicates within 150 m (`ST_DWithin`), 6 hours, and matching species (`LOWER(species)`), removing `pgvector` embedding requirements.
  4. **Dispatch & Escalation:** Alerts target verified, on-duty volunteers within 5 km (configurable), ranked by $S_{ij}$; unaccepted cases older than 10 minutes widen radius (e.g., 15 km) and flag escalation.
- **Consequences:** Lightweight backend (`uv sync --group dev`), clear role-based navigation, no local ML weight downloads, and external photo privacy notice required in docs (`photos sent to Google Gemini API`).
