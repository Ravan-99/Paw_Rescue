# PawRescue — Live Smoke Test Checklist

Use this checklist to verify a live Supabase + Flask + React PWA setup end-to-end.

## Prerequisites
1. `supabase/setup_all.sql` executed in Supabase **SQL Editor** (plus optional `supabase/seed.sql`).
2. `backend/.env` configured with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optional `GEMINI_API_KEY`.
3. `frontend/.env.local` configured with `VITE_API_BASE_URL=http://127.0.0.1:5000`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
4. Backend running on `http://127.0.0.1:5000` and Frontend running on `http://127.0.0.1:5173`.

## Smoke Test Steps
1. **Splash -> Home:** Open `http://127.0.0.1:5173/` in an incognito window -> Welcome screen renders -> click **Get started** / **Report** -> navigates to `/home`; reload `/` -> skips splash directly to `/home`.
2. **Citizen Signup & 4-Step Report:**
   - Sign up as Citizen at `/auth` -> redirects to `/home`.
   - Open `/report` -> Step 01 upload compressed JPEG -> Step 02 pick pin on map -> Step 03 select condition & enter/speak description -> Step 04 click **Generate AI Brief** -> verify `"AI suggestion"` (or `"AI unavailable - manual triage"` if no `GEMINI_API_KEY`) -> click **Submit Rescue Report** -> follow link to `/track/:id`.
3. **Volunteer Signup -> Pending -> Admin Approval:**
   - Sign up a second account as `volunteer` with name, phone, and area -> lands on `/volunteer/pending` (`"Awaiting verification"`).
   - Sign in as an `admin` account -> open `/admin` -> click **Approve** on the pending volunteer.
4. **On-Duty Alert, Accept & Live Status Updates:**
   - Sign back in as the verified volunteer -> open `/volunteer` -> toggle **On duty** + **Share location**.
   - Open `/cases/:id` for the new report -> verify Rescue Brief & equipment chips -> **Slide to accept** -> status becomes `Accepted`.
   - Progress status to `In Progress` -> `Rescued` -> verify the citizen's `/track/:id` page updates via Supabase Realtime without refreshing.
5. **Uber-Style Live Tracking & DEV Simulator:**
   - Submit a fresh Pending rescue case as Citizen and note its `/track/:id` URL (`"Looking for nearby volunteers..."` radar card). As the verified volunteer, open `/cases/:id`, **Slide to accept**, and confirm the top ETA/distance card, `"You are sharing your live location for Case #..."` banner, transport mode selector, and `"Open in Google Maps"` link appear.
   - Expand the **DEV Volunteer GPS Simulator** (local dev only) -> select `Normal trip` (`2x`) -> click **Start simulation**; confirm the citizen's `/track/:id` bottom sheet switches from radar to the live moving marker, route polyline, volunteer badge (`first_name`, verified badge, mode), and `~X min away` ETA headline.
   - Click **Stop sharing** on `/cases/:id` -> confirm `/track/:id` displays `"Volunteer location paused"`; click **Resume sharing** -> test **Can't continue** (returns status to `Pending` and deletes live location row) or **Mark rescued** -> confirm `public.volunteer_live_location` has 0 rows remaining for that `case_id` and `/track/:id` shows `"Animal rescued safely"` (when marked Rescued) or returns to `"Looking for nearby volunteers..."` (when released).
6. **Privacy & Non-Participant Check:** Open `GET http://127.0.0.1:5000/api/reports` without auth -> verify only `coarse_location` (~300–500 m) is returned and zero reporter/volunteer live positions appear. Call `GET http://127.0.0.1:5000/api/reports/<id>/live-state` as an unrelated citizen or unaccepted volunteer -> confirm HTTP `403 FORBIDDEN`.
