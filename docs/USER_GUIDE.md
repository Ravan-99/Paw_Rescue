# PawRescue User Guide

This guide covers workflows for **Citizens (Reporters)**, **Verified Volunteers / Organizations**, and **Administrators**. PawRescue supports both **English (`EN`)** and **Bangla (`বাংলা`)** via the language switcher in the navigation bar.

---

## 1. Citizen Guide (Reporting & Live Tracking)

Citizens can submit rescue reports from the **Report Animal** page (`/report`) and view city-wide alerts on the **Live Map** (`/map`).

### 1.1 Submitting a Rescue Report (`/report`)
1. **Upload or Capture a Photo (JPEG, PNG, or WebP):**
   - Select or capture an image of the animal.
   - PawRescue automatically compresses the image client-side to **$\le 1\text{ MB}$** (`frontend/src/lib/imageCompression.ts`) before upload to save mobile data and ensure reliable delivery on low-bandwidth connections.
   - You can preview the original vs. compressed size or remove/replace the photo before submitting.
2. **Select Animal Condition:**
   - Choose one of: **Injured**, **Sick**, **Abandoned**, or **Needs Assistance**.
3. **Add Description (Typing or Bangla/English Voice Input):**
   - Type landmarks, visible injuries, or urgency notes in **Description & Notes**.
   - Alternatively, click **Voice Input (`en-US` / `bn-BD`)** to dictate using your browser's Web Speech API (`useVoiceInput`). Click **Stop Voice Input** when finished.
4. **Pin Location (GPS or Interactive Map):**
   - Click **Use My GPS** to populate your current coordinates, or tap/click directly on the Leaflet map pin-picker (`LeafletMap`).
   - PawRescue optionally resolves a readable **Landmark / Address** using the rate-limited Nominatim reverse-geocode endpoint (`GET /api/geocode/reverse`).
5. **Submit Online & View Advisory AI Assessment:**
   - Click **Submit Rescue Report** (`POST /api/reports`).
   - When AI triage is available, PawRescue displays an **AI Triage Assessment** card badged **`"AI suggestion"`** showing Detected Species, Suggested Condition, Estimated Severity (`0.00–1.00`), and Confidence, along with the disclaimer: *"Advisory only — verified human volunteers retain final authority."*
   - If the AI service is unavailable or times out, your report is still saved safely and routed to **manual volunteer triage** (`degraded_manual_triage`).

### 1.2 Offline Queue & Auto-Sync
- If your device loses internet connectivity, PawRescue displays an offline banner and changes the submit button to **Save to Offline Queue**.
- Queued reports (including compressed photo data) are stored locally in browser `localStorage` (`pawrescue_offline_reports_v1`).
- Once connectivity returns, PawRescue automatically syncs queued reports—or you can click **Sync Now** in the **Offline Report Queue** panel.

### 1.3 Live Status Tracking & Coarse Public Map (`/map`)
- After submitting online, **Latest Report Status** tracks your report in real time via Supabase Realtime (`Pending` $\rightarrow$ `Accepted` $\rightarrow$ `In Progress` $\rightarrow$ `Rescued`).
- On the **Live Map** (`/map`), anyone can filter reports by status (**All**, **Pending**, **Accepted**, **In Progress**, **Rescued**) and see live updates.
- **Privacy Protection:** Public map pins show only a **coarse ~300–500 m location** (`coarse_location`) and never display reporter contact details.

---

## 2. Volunteer & Organization Guide (`/volunteer`)

Exact coordinates, prioritized case queues, rescue claiming, AI feedback, and duplicate management are restricted to **verified** volunteers, organizations, and admins.

### 2.1 Sign In & Registration
1. **Create an Account / Sign In (`/auth`):**
   - Register or sign in with your email and password via Supabase Auth.
2. **Apply as a Volunteer or Organization (`/volunteer`):**
   - If your account is not yet verified, fill out the **Volunteer & Organization Registration** form (`POST /api/volunteers/register`) with your full name, optional phone number, and registration type (**Volunteer** or **Rescue Organization** + organization name).
   - Your account enters `pending admin verification` until an administrator approves it.

### 2.2 Prioritized Nearby Rescue Queue ($S_{ij}$)
1. Once verified, open **Volunteer Dashboard** (`/volunteer`).
2. Set your search **Radius (km)** and click **Load Nearby Cases** (`GET /api/reports/nearby`).
3. Cases are plotted on the volunteer map with **exact coordinates** and ranked in descending order by the **Priority Score ($S_{ij}$)**:
   $$S_{ij} = \alpha \cdot \text{severity}_i + \beta \cdot \ln(1 + \text{waiting\_time\_hours}_i) + \gamma \cdot \exp\left(-\frac{\text{distance}_{ij}}{\tau}\right)$$
   - Default weights from `priority_config`: $\alpha = 0.50$ (severity), $\beta = 0.30$ (waiting time), $\gamma = 0.20$ (proximity), $\tau = 5.0\text{ km}$.
   - Each card displays **Priority Score (`S_ij`)**, **Distance**, **Exact Coordinates**, and AI triage suggestions.

### 2.3 Accepting & Updating a Rescue Case
1. Click **Accept Rescue** (`POST /api/reports/:id/accept`) on a `Pending` case.
   - The backend uses an atomic database row lock (`FOR UPDATE` in `accept_report_atomic`) so two volunteers cannot claim the same animal simultaneously.
2. Once assigned, use **Update Status** (`PATCH /api/reports/:id/status`) with an optional **Status note** to progress the case:
   - `Accepted` $\rightarrow$ **In Progress** $\rightarrow$ **Rescued** (or **Cancelled** if needed).
   - Status changes are recorded in `status_history` and broadcast immediately to citizens and the Live Map via Supabase Realtime.

### 2.4 Human-in-the-Loop (HITL) AI Override & Confirmation
1. On any case card, click **Override / Confirm AI** to open the **AI Override / Confirm (Human-in-the-Loop)** panel.
2. Choose the **Field to review** (**Species**, **Condition**, or **Severity (0–1)**).
3. Enter the verified **Human value** and click **Save Human Override**, or click **Confirm AI Value** (`POST /api/reports/:id/ai-feedback`).
4. Corrections are stored in `ai_feedback` for model evaluation and auditability.

### 2.5 Managing Potential Duplicate Reports
- When `pgvector` + PostGIS detects a visually and spatially similar recent report, it appears under **Potential Duplicate Reports** with match percentage and distance in meters.
- Click **Merge** to mark the report as a `Duplicate` linked to the primary report, or **Unmerge** if they are distinct animals (`POST /api/duplicates/:id/confirm`).

---

## 3. Administrator Guide

Administrators (`role = 'admin'`) have all verified responder capabilities plus volunteer/organization verification:
- **Verify Volunteers / Organizations:** Approve or revoke responder verification via `PATCH /api/admin/volunteers/:profile_id/verify` (setting `is_verified` and updating `app_metadata.role` in Supabase).
- **Privilege Protection:** Non-admin users are blocked at the database level (`trg_profiles_prevent_escalation`) from modifying their own `role` or `is_verified` status.
