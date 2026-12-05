# PawRescue Security Audit Report

**Audit Date:** 2026-12-05
**Scope:** `supabase/migrations/*`, `backend/app/*`, `frontend/src/*`
**Auditor:** QA & Security Agent (Phase 5)

---

## Executive Summary

All core security controls — Row Level Security (RLS), coarse-only public location exposure, JWT verification without `user_metadata` trust, DB-backed rescuer verification, magic-byte + MIME + 1 MB image validation, `storage_path` IDOR prevention, Flask-Limiter rate limiting, Leaflet popup XSS escaping, and secret hygiene — are implemented and verified in the codebase.

---

## 1. Database & Row Level Security (RLS)

### 1.1 RLS Enabled on All 10 Tables
Verified in `supabase/migrations/0002_rls_policies.sql` (lines 4–13):
- `public.organizations`
- `public.profiles`
- `public.reports`
- `public.report_images`
- `public.status_history`
- `public.rescue_assignments`
- `public.ai_feedback`
- `public.duplicate_links`
- `public.priority_config`
- `public.notifications`

### 1.2 Explicit `GRANT`s & Privilege Escalation Prevention
- `0002_rls_policies.sql` (lines 16–31):
  - `service_role` receives `ALL` on tables and sequences.
  - `anon` receives **no** direct `GRANT` on `public.reports`, `public.profiles`, `public.rescue_assignments`, `public.status_history`, `public.ai_feedback`, `public.duplicate_links`, `public.priority_config`, or `public.notifications` (only `SELECT` on `public.organizations` and `public.public_reports_view`).
- Self-promotion prevention trigger `trg_profiles_prevent_escalation` (`0002_rls_policies.sql`, lines 66–94): blocks non-admin updates to `profiles.role` or `profiles.is_verified`.
- Storage bucket `report-images` (`0002_rls_policies.sql`, lines 355–390): enforces `file_size_limit = 1048576` (1 MB) and `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`, with `owner = auth.uid()` required on upload and delete (or `is_admin()`).
- Privileged `SECURITY DEFINER` RPCs in `0006_nearby_and_dispatch_rpcs.sql` (`get_nearby_reports`, `accept_report_atomic`) set `SET search_path = public` and explicitly `REVOKE ALL ... FROM PUBLIC` + `GRANT EXECUTE ... TO service_role` (lines 31–32, 101–102, 113–114, 167–168).

### 1.3 Coarse-Only Public Privacy (`public_reports_view`)
- `0001_initial_schema.sql` (lines 76–124): `trg_reports_set_coarse_location` snaps `location` to a `0.004` degree (~400 m) grid with deterministic `[-0.0008, +0.0008]` degree jitter into `coarse_location`.
- `0001_initial_schema.sql` (lines 245–260): `public.public_reports_view` selects only `coarse_location` (never `location`, `reporter_id`, or contact info) and grants `SELECT` to `anon, authenticated`.
- `backend/app/routes/reports.py` (lines 264–291, 326–348): `GET /api/reports` returns `PublicReportSummary` (`coarse_location` only); `GET /api/reports/<report_id>` returns `exact_location` only when the authenticated caller is the `reporter_id` or passes `supabase.is_user_verified_rescuer(user.id)`.

---

## 2. Authentication & Authorization (JWT + DB Verification)

- **Role Source (`app_metadata.role` only):**
  - Backend: `backend/app/auth.py` (`_extract_role`, lines 97–109) reads `claims.get("app_metadata", {}).get("role")` (or top-level non-`authenticated` role claim), never `user_metadata`.
  - Frontend: `frontend/src/context/AuthContext.tsx` (`extractRole`, lines 6–18) reads `user?.app_metadata?.role ?? 'public_user'`, never `user_metadata`.
- **JWKS Caching:**
  - Verified `backend/app/auth.py` (lines 29–34): `PyJWKClient(jwks_url)` is instantiated **without** `cache_keys=True` (avoiding stale/unbounded JWKS key cache issues).
  - Token algorithms are explicitly partitioned into `_SYMMETRIC_ALGS` (`HS256`/`HS384`/`HS512`) and `_ASYMMETRIC_ALGS` (`RS*`/`ES*`/`EdDSA`), rejecting `none` or unsupported algorithms with `401 UNAUTHORIZED`.
- **Database Verification of Rescuers:**
  - `backend/app/routes/reports.py`: both `GET /api/reports/nearby` (line 299) and `POST /api/reports/<report_id>/accept` (line 356) call `_ensure_verified_rescuer(supabase, g.current_user.id)` in addition to `@require_role("volunteer", "organization", "admin")`.
  - `backend/app/services/supabase_client.py` (`is_user_verified_rescuer`, lines 952–980): queries `public.profiles` for `is_verified == True` and `role in {"volunteer", "organization", "admin"}`, preventing unverified or demoted users from accessing exact coordinates or claiming rescues.

---

## 3. File Upload & IDOR Controls

- **Size & Magic-Byte Validation:**
  - `backend/app/services/image_validation.py` (`validate_image_bytes`, lines 5–42): enforces `MAX_IMAGE_BYTES = 1_048_576` (1 MB, returning `413 INVALID_IMAGE`) and inspects magic bytes for JPEG (`\xff\xd8\xff`), PNG (`\x89PNG\r\n\x1a\n`), and WebP (`RIFF....WEBP`), returning `400 INVALID_IMAGE` on mismatch.
- **MIME Type Cross-Check:**
  - `backend/app/routes/triage.py` (`run_triage`, lines 48–67): checks `uploaded.mimetype` against `_ALLOWED_MIME_FORMATS` (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`) and verifies `detected_format == expected_format`.
- **`storage_path` IDOR Prevention:**
  - `backend/app/routes/reports.py` (`_validate_storage_path_ownership`, lines 29–42): rejects empty paths, leading `/`, `\`, `..`, and any path not prefixed with `{user.id}/`, returning `403 FORBIDDEN` if a client attempts to reference another user's uploaded object.

---

## 4. Rate Limiting, XSS Escaping & Secrets Scan

### 4.1 Rate Limiting (`Flask-Limiter`)
- `backend/app/__init__.py` (lines 17, 35–36, 53): initializes `Limiter(key_func=get_remote_address)` with default `200 per minute` (`RATELIMIT_ENABLED` configurable).
- `backend/app/routes/geocode.py` (line 32): applies `@limiter.limit("30/minute")` on `GET /api/geocode/reverse` with a 1-hour in-memory TTL cache to protect the upstream Nominatim API.

### 4.2 XSS Escaping
- `frontend/src/components/LeafletMap.tsx` (`escapeHtml`, lines 29–36, used at lines 151–156): escapes `&`, `<`, `>`, `"`, `'` on `item.title`, `item.status`, and `item.subtitle` before passing HTML strings to `circle.bindPopup(...)`.
- Scan across `backend/app` and `frontend/src` for `dangerouslySetInnerHTML` and `innerHTML` returned **0 matches**.

### 4.3 Secrets & Configuration Scan
- `backend/app/config.py` (lines 7–49): all sensitive keys (`supabase_url`, `supabase_anon_key`, `supabase_service_role_key`, `supabase_jwt_secret`) default to empty strings `""` and are loaded from environment/`.env`.
- Scan across `backend/app`, `frontend/src`, and `supabase/migrations` for hardcoded JWTs (`eyJ...`), OpenAI/Stripe keys (`sk-...`), Google API keys (`AIza...`), AWS keys (`AKIA...`), and GitHub tokens (`ghp_...`) returned **0 matches**.

---

## 5. Verification Evidence

| Check | Command / Source | Result |
|---|---|---|
| Pattern scan (`cache_keys`, `user_metadata`, `dangerouslySetInnerHTML`, `innerHTML`) | PowerShell `Select-String` on `backend/app`, `frontend/src` | Only 2 comments confirming `user_metadata` is never trusted; 0 `cache_keys`, 0 `dangerouslySetInnerHTML`/`innerHTML` |
| Secrets scan (`eyJ...`, `sk-...`, `AIza...`, `AKIA...`, `ghp_...`) | PowerShell `Select-String` on `backend/app`, `frontend/src`, `supabase/migrations` | 0 matches |
| Playwright E2E test discovery | `npx playwright test --list` (in `frontend/`) | Listed 1 test: `[chromium] › rescue-flow.spec.ts:38:3` |
| Locust load test syntax | `uv run --no-sync python -m py_compile tests/locustfile.py` (in `backend/`) | Exited with code 0 |

### Advisory Note for Production Hardening
- `backend/app/config.py` defaults `cors_origins` to `"*"` for local development; ensure `CORS_ORIGINS` is restricted to the deployed frontend origin(s) in production.
- To execute the Playwright E2E suite locally in a browser, install Chromium once via `npx playwright install chromium` in `frontend/` and run `npx playwright test`.
