# PawRescue Uber-Style Live Tracking Architecture & Design

> Step 0 Design Analysis (prior to implementation on `feature/uber-style-live-tracking`).

## 1. Current State Inventory

### What Already Exists
- **Basemap component:** [LeafletMap.tsx](file:///d:/Desktop/Paw_rescue/frontend/src/components/LeafletMap.tsx) renders OpenStreetMap tiles (using a CSS invert filter for dark mode), markers, an active pulse ring, a blue `userLocation` dot, a green `liveBeacon` dot, and a yellow `routePoints` polyline.
- **Live Map page:** [MapPage.tsx](file:///d:/Desktop/Paw_rescue/frontend/src/pages/MapPage.tsx) watches local browser geolocation (`navigator.geolocation.watchPosition`), computes an OSRM route client-side via [routing.ts](file:///d:/Desktop/Paw_rescue/frontend/src/lib/routing.ts), subscribes to `public.reports` Postgres Changes via [useRealtimeReports.ts](file:///d:/Desktop/Paw_rescue/frontend/src/hooks/useRealtimeReports.ts), and shows a floating bottom card + list `BottomSheet`.
- **Tracking & Navigation views:** [TrackReportPage.tsx](file:///d:/Desktop/Paw_rescue/frontend/src/pages/TrackReportPage.tsx) shows a static `LeafletMap` at `coarse_location` plus a 4-step `StatusTimeline`. [CaseDetailPage.tsx](file:///d:/Desktop/Paw_rescue/frontend/src/pages/CaseDetailPage.tsx) handles volunteer accept (`SlideToAccept`), status transitions, AI Rescue Brief, and duplicate links.
- **Database & RLS:** Migrations `0001`–`0009` (`profiles`, `reports`, `rescue_assignments`, `status_history`, `notifications`, `admin_set_volunteer_verification`, PostGIS geography + coarse pins).

### What Is Mocked or Simplified
- `MapPage.tsx` currently routes from the viewer's own `userLocation` (or hard-coded `DHAKA_ANCHOR`) to `coarse_location`, rather than tracking the **assigned volunteer's moving position** on an accepted case.
- `TrackReportPage.tsx` has no moving volunteer marker, no animated heading interpolation, no ETA/arrival state progression (`Accepted -> On the way -> Arrived -> In progress -> Rescued`), no pre-accept radar/widening-radius feedback, and no draggable peek/half/full Uber-style bottom sheet.
- `routing.ts` calls the public `router.project-osrm.org` demo server directly from the browser on every marker/location change without distance-deviation thresholds or a secret-keyed backend routing proxy.

### What Is Missing
- `public.volunteer_live_location` table (last-known position only, cleared on close/pause) with strict participant-only RLS and `realtime.messages` private channel authorization for `case:{id}`.
- Backend endpoints for live location update (`POST /api/reports/:id/live-location`, rate-limited, monotonic timestamps, assigned volunteer only), live state fetch (`GET /api/reports/:id/live-state`), volunteer release (`POST /api/reports/:id/release` for *"Can't continue"*), and server-side cached routing (`GET /api/route` with OpenRouteService + OSRM/Haversine fallback).
- Volunteer tracking engine: `watchPosition` throttling (~3–5 s / >= 5 m or heading delta >= 15°), dual-rate Broadcast + DB persistence (~15–30 s), Screen Wake Lock + background warning, transport mode selector (`walking`, `bike`, `car`, `rickshaw`), sharing pause/resume controls, and *"Open in Google Maps"* deep link.
- Reporter smooth marker interpolation + heading rotation (~1 s easing), auto-fit framing with bottom-sheet padding & manual-pan override (*Recenter* button), 20–30 s staleness detection, and backoff reconnect.
- Dedicated volunteer navigation mode on `/cases/:id` and a DEV/DEMO-only **Volunteer Simulator** with presets.

---

## 2. Architecture & Data Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    participant V as Assigned Volunteer Device
    participant SB_RT as Supabase Realtime Private Channel (case:id)
    participant API as Flask Backend (/api/reports/:id/*, /api/route)
    participant DB as Postgres + PostGIS (volunteer_live_location, reports)
    participant R as Reporter / Admin Device

    V->>API: POST /api/reports/:id/accept (atomic lock)
    API->>DB: rescue_assignments + reports.status='Accepted'
    DB-->>SB_RT: Trigger/Postgres Change (Accepted)
    V->>V: Enable WakeLock + watchPosition (3-5s / >=5m filter)
    loop Every ~3-5s while moving & sharing enabled
        V->>SB_RT: Broadcast {lat, lng, heading, speed, ts, transport_mode}
        SB_RT-->>R: Authorized Broadcast payload (RLS private channel)
        R->>R: Interpolate marker + rotate heading cone (~1s ease)
    end
    loop Every ~15-30s or pause/arrival
        V->>API: POST /api/reports/:id/live-location (validated, monotonic, rate-limited)
        API->>DB: UPSERT volunteer_live_location (last-known only)
    end
    R->>API: GET /api/route (if deviated >50m or >30-60s)
    API-->>R: Cached ORS/OSRM polyline + ETA/distance (approx fallback if offline)
    V->>API: PATCH /api/reports/:id/status (Rescued / Cancelled / Release)
    API->>DB: DELETE volunteer_live_location row + status_history
    DB-->>R: Case closed, live marker cleared
```

---

## 3. Privacy & Security Rules (Enforced Server-Side)

1. **Active-case scope only:** Live volunteer coordinates are accepted and readable **only** while the report is `Accepted` or `In Progress`, and **only** by:
   - the `reporter_id` of that report (note: anonymous unauthenticated reports do not have a `reporter_id` JWT, so anonymous tracking uses coarse case status & ETA summary on `/track/:id` unless signed in — **no exact coordinates to anonymous sessions**),
   - the assigned `volunteer_id` in `public.rescue_assignments`,
   - users with role `admin`.
2. **Never exposed publicly:** Never sent to `/api/reports` public list, `/map` public view, non-assigned volunteers, or anonymous users.
3. **Explicit consent & pause:** Sharing starts only after the volunteer accepts AND grants geolocation permission. A persistent *"You are sharing your live location"* banner provides a **Stop sharing** control (`is_paused = true`), which stops broadcasts and notifies the reporter (*"Volunteer location paused"*). Sharing stops automatically and deletes `volunteer_live_location` on `Rescued`, `Cancelled`, `Pending` (reassigned/released), or sign-out.
4. **Private Realtime channel RLS + backend fallback:** Channels use `case:{id}` with `{ config: { private: true } }` backed by RLS policies on `realtime.messages` checking `public.can_access_case_live_location(realtime.topic(), auth.uid())`. Because some self-hosted or older Realtime configurations vary on `realtime.messages` permissions, all updates and initial/resync reads also enforce strict authorization in Flask (`GET /api/reports/:id/live-state`, `POST /api/reports/:id/live-location`).
5. **Minimal retention:** `public.volunteer_live_location` stores **only the single latest row per `case_id`** (primary key `case_id`), never a historical breadcrumb trail. The row is **deleted immediately** when the case transitions to `Rescued`, `Cancelled`, or `Pending` (released).
6. **Input validation & rate limiting:** Server rejects invalid lat/lng (`[-90, 90]`, `[-180, 180]`), invalid heading (`[0, 360]`), negative speed/accuracy, non-monotonic `client_ts` (older than persisted `client_ts`), updates below 2 s interval (`429 RATE_LIMITED`), and updates from any non-assigned user (`403 FORBIDDEN`).
7. **Coarse public locations:** `/api/reports` and public `/map` only ever return ~300–500 m coarse coordinates (`coarse_location`). Exact `reports.location` is exposed only to verified volunteers and, for navigation, on the assigned volunteer's detail endpoints. Reporter contact details are never exposed.

---

## 4. Provider Choices, Official Terms & Quotas

### Basemap Tiles: CARTO Basemaps (Light: Positron, Dark: Dark Matter) + OSM Fallback
- **Source & Attribution (CARTO docs):**
  - Light (Positron): `https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png`
  - Dark (Dark Matter): `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png`
  - Legal attribution required: `© OpenStreetMap contributors, © CARTO`
- **Usage Terms:** Free tier for non-commercial/teaching/personal projects up to **5 million tile requests/month** (1 million/month commercial) with a free API key from CARTO Basemaps Generator (`?key=VITE_CARTO_API_KEY`). Note: CARTO documents that unkeyed direct platform endpoints can serve watermarked tiles; our config reads `VITE_CARTO_API_KEY` (optional `VITE_MAP_LIGHT_URL` / `VITE_MAP_DARK_URL` overrides) and gracefully falls back to OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, attribution `© OpenStreetMap contributors`) if no key is configured or tiles error.

### Routing & ETA: OpenRouteService (Backend) + OSRM Demo Fallback + Approx Fallback
- **Primary (configured):** **OpenRouteService (ORS)** Directions GeoJSON API (`api.openrouteservice.org/v2/directions/{profile}/geojson`), authenticated via backend-only `ORS_API_KEY` (never exposed to the frontend). Official Free Tier quota is structured (> 2,000–8,000 requests/day depending on endpoint, rate-limited per minute). Maps volunteer transport modes (`car` → `driving-car`, `bike` → `cycling-regular`, `walking` → `foot-walking`, `rickshaw` → `cycling-regular` with urban speed adjustment).
- **Development Fallback (unkeyed):** **OSRM Demo Server** (`router.project-osrm.org/route/v1/...`), explicitly non-SLA sandbox with ~5,000 req/min global cap and `HTTP 429` throttling risk — never relied upon solely.
- **Offline / Quota Exceeded Fallback:** Straight-line Haversine distance with mode-specific urban speed (`walking` 4.5 km/h, `rickshaw` 14 km/h, `bike` 22 km/h, `car` 24 km/h), marked explicitly as `"approx."` (`is_approx: true`) in the UI.
- **Caching & Throttling:** Backend caches routes for **60 seconds** quantized to ~50 m grid cells (`0.0005°`) + transport mode; frontend recomputes only when volunteer moves `> 50 m` from last routed point or `>= 30 s` have elapsed.

### Realtime Mechanism: Supabase Realtime v2 (`@supabase/supabase-js ^2.49.1`)
- **Primary live stream:** Private Broadcast channel `case:{id}` (`{ config: { private: true } }`) authorized by RLS policies on `realtime.messages` using `realtime.topic()` and `extension IN ('broadcast', 'presence')`.
- **Database changes & resync:** Postgres Changes subscription on `reports` (for status transitions) and `volunteer_live_location` (`GET /api/reports/:id/live-state` on initial mount and after reconnect).
- **Reconnection:** Exponential backoff retry + online/offline listener + 25 s staleness timer (`"Reconnecting / Last seen ... ago"`, dimmed marker).

---

## 5. Failure Modes & Mitigations

| Failure Mode | Mitigation |
| --- | --- |
| Browser tab backgrounded / screen sleeps on volunteer phone | Request Screen Wake Lock (`navigator.wakeLock`), re-acquire on `visibilitychange`, show clear banner when page is hidden notifying volunteer tracking pauses in background. |
| Geolocation permission denied / insecure HTTP context | Detect `window.isSecureContext` and `PERMISSION_DENIED`; display translated message explaining HTTPS requirement and allow manual status progression (`I've arrived`, `Start rescue`, `Rescued`). |
| GPS signal loss (20–30 s without updates) | Reporter marks volunteer marker dimmed, shows `"Last seen X ago"` + `"Reconnecting"`, and preserves last route/pin. |
| Volunteer stops sharing or releases case | Clicking **Stop sharing** marks `is_paused = true` and shows *"Volunteer location paused"* on reporter view; clicking **Can't continue** returns case to `Pending` and deletes live location row. |
| Routing quota exceeded / offline | Fall back seamlessly to straight-line polyline + Haversine `"approx."` ETA without blocking tracking. |
| Realtime WebSocket drops | Show Reconnecting indicator, auto-resync via `GET /api/reports/:id/live-state`, and fall back to periodic polling while disconnected. |
