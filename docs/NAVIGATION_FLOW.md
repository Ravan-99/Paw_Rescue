# PawRescue Navigation & User Flow Analysis

> **Scope:** Static audit of all routes, navigation bars, buttons, links, CTAs, and role guards in `frontend/src/` (`App.tsx`, `Layout.tsx`, `FloatingBottomNav.tsx`, `HomePage.tsx`, `WelcomePage.tsx`, `ReportPage.tsx`, `MapPage.tsx`, `VolunteerDashboardPage.tsx`, `AuthPage.tsx`, `DesignSystemPage.tsx`, `AuthContext.tsx`).

---

## a) Screen & CTA Inventory

### 1. Router & Global Entry (`frontend/src/App.tsx`)

| Route | Component | Role Guard | Notes |
| --- | --- | --- | --- |
| `/` | `HomePage` | None | Directly loads landing page; no first-visit splash check (`App.tsx:37`). |
| `/welcome` | `WelcomePage` | None | Full-bleed mobile onboarding (`App.tsx:38`). |
| `/report` | `ReportPage` | None | 4-section single-page intake form (`App.tsx:39`). |
| `/map` | `MapPage` | None | Full-bleed dark map + bottom sheet (`App.tsx:40`). |
| `/volunteer` | `VolunteerDashboardPage` | None (in-page conditional) | Shows registration form if `!isVolunteerOrAbove`, queue if verified (`App.tsx:41`). |
| `/auth` | `AuthPage` | None | Sign-in / Sign-up / Signed-in card (`App.tsx:42`). |
| `/design` | `DesignSystemPage` | None | Dev/UI kit showcase exposed in production (`App.tsx:43`). |
| `*` | `<Navigate to="/" replace />` | None | Catch-all redirects to `/` (`App.tsx:44`). |

**Missing Target Routes:** `/home`, `/track/:id`, `/my-reports`, `/cases/:id`, `/my-cases`, `/admin`.

---

### 2. Global Chrome (`frontend/src/components/Layout.tsx`) & `FloatingBottomNav.tsx`

- **Chrome Suppression (`Layout.tsx:26-28`):** Returns bare `{children}` when `location.pathname === '/welcome'`.
- **Skip Link (`Layout.tsx:34-36`):** `<a href="#main-content">` -> focuses `<main id="main-content">`.
- **Brand Logo (`Layout.tsx:40-52`):** `<Link to="/">` -> `/` (`HomePage`).
- **Desktop Header Nav (`Layout.tsx:55-95`):**
  - `How it works` (`Layout.tsx:59-64`): `<a href="/#how-it-works">` -> triggers full-page reload when clicked from non-`/` routes (`#how-it-works` only exists at `HomePage.tsx:252`).
  - `Live Map` (`Layout.tsx:65-76`): `<NavLink to="/map">` -> `/map`.
  - `Volunteer Dashboard` (`Layout.tsx:77-88`): `<NavLink to="/volunteer">` -> `/volunteer` (**visible to all users**, including anonymous & `public_user`).
  - `Welcome` (`Layout.tsx:89-94`): `<NavLink to="/welcome">` -> `/welcome`.
- **Desktop Header Right Controls (`Layout.tsx:98-151`):**
  - `<LanguageToggle />` (`Layout.tsx:99`): switches EN/BN.
  - Theme toggle button (`Layout.tsx:101-112`): toggles light/dark.
  - `Report Animal` (`Layout.tsx:114-120`): `<Link to="/report">` -> `/report` (`hidden sm:inline-flex`, hidden on `<640px` mobile header).
  - Auth button (`Layout.tsx:122-139`):
    - If `user`: Sign Out button (`onClick={() => void signOut()}`, `hidden md:inline-flex`, stays on current route).
    - If `!user`: `<Link to="/auth">` (`hidden md:inline-flex`).
  - Mobile menu toggle (`Layout.tsx:141-150`): toggles `menuOpen` (`md:hidden`).
- **Mobile Drawer Nav (`Layout.tsx:155-204`):**
  - `Report Animal` (`Layout.tsx:161-167`): `<NavLink to="/report">` -> `/report`.
  - `Live Map` (`Layout.tsx:168-174`): `<NavLink to="/map">` -> `/map`.
  - `Volunteer Dashboard` (`Layout.tsx:175-181`): `<NavLink to="/volunteer">` -> `/volunteer` (visible to all roles).
  - `Welcome` (`Layout.tsx:182-188`): `<NavLink to="/welcome">` -> `/welcome`.
  - `Design System` (`Layout.tsx:189-195`): `<NavLink to="/design">` -> `/design` (inconsistent with desktop header, which omits `/design`).
  - `Sign In` (`Layout.tsx:196-202`): `<NavLink to="/auth">` -> `/auth` (**always shows Sign In even when `user` is signed in; no Sign Out button in mobile drawer**).
- **Footer (`Layout.tsx:211-231`):**
  - `Design System` (`Layout.tsx:215-217`): `<Link to="/design">` -> `/design`.
  - `Welcome` (`Layout.tsx:218-220`): `<Link to="/welcome">` -> `/welcome`.
  - `GitHub` (`Layout.tsx:221-228`): external `<a href="https://github.com/Ravan-99/Paw_Rescue">`.
- **`FloatingBottomNav.tsx` (`frontend/src/components/ui/FloatingBottomNav.tsx:19-68`):**
  - **Unreachable / Unused in real navigation:** Built as a reusable mobile bottom nav component, but never mounted in `Layout.tsx`. Only rendered with local state in `DesignSystemPage.tsx:238-262`.

---

### 3. Screen-by-Screen CTA & Defect Inventory

#### `/welcome` — `WelcomePage.tsx`
- **Top-left Back/Brand Pill (`WelcomePage.tsx:47-54`):** `<Link to="/">` -> `/` (`HomePage`).
- **Top-right Language Toggle (`WelcomePage.tsx:56`):** `<LanguageToggle />`.
- **Yellow REPORT Orb (`WelcomePage.tsx:110-123`):** Click (`onClick={goToReport}`) OR swipe up (`onDragEnd={handleSwipeEnd}`, `offset.y <= -42`) -> `navigate('/report')`.
- **Explore Map Pill (`WelcomePage.tsx:130-135`):** `<Link to="/map">` -> `/map`.
- **Gaps:** No Sign In / Volunteer Sign Up CTA on `/welcome`; no `localStorage` flag to skip splash on return visits.

#### `/` — `HomePage.tsx`
- **Hero Primary CTA (`HomePage.tsx:93-98`):** `<Link to="/report">` ("Report an animal").
- **Hero Secondary CTA (`HomePage.tsx:99-104`):** `<Link to="/map">` ("View live map").
- **Map Preview CTA (`HomePage.tsx:313-318`):** `<Link to="/map">` ("Explore live map").
- **Urgent Cases "View all" (`HomePage.tsx:362-368`):** `<Link to="/map">`.
- **Urgent Cases Cards (`HomePage.tsx:372-403`):** 3 mock `<article>` cards (`DEMO_MOCK_CASES`) — **dead/non-interactive cards** (no `<Link>` or `onClick` to view case details or track).
- **Dark CTA Band (`HomePage.tsx:449-453`):** `<Link to="/volunteer">` ("Join as Volunteer").
- **Gaps:** Single generic landing page for all roles; no "My Reports" CTA for citizens; no Admin entry.

#### `/report` — `ReportPage.tsx`
- **Progress Step Labels (`ReportPage.tsx:582-587`):** `01 Photo`, `02 Details`, `03 Location`, `04 Submit` — static `<span>` labels, not interactive wizard steps. All 4 steps render in one scrolling `<form>` (`ReportPage.tsx:629-1010`); no pre-submit "Review with AI Rescue Brief" step.
- **Sync Offline Queue (`ReportPage.tsx:613-625`):** `PillButton` (`onClick={handleSyncQueue}`) when `queuedCount > 0`.
- **Photo Input (`ReportPage.tsx:656-663`) & Remove Photo (`ReportPage.tsx:696-703`):** Local image compression + preview.
- **Condition Chips (`ReportPage.tsx:735-743`):** `Chip` buttons (`injured`, `sick`, `abandoned`, `needs_assistance`).
- **Voice Input Toggle (`ReportPage.tsx:779-794`):** `PillButton` (`onClick={handleVoiceToggle}`).
- **Use My GPS (`ReportPage.tsx:852-860`):** `PillButton` (`onClick={handleUseMyGps}`).
- **Location Search (`ReportPage.tsx:879-889`) & Result Items (`ReportPage.tsx:905-912`):** Search + select geocode item.
- **Map Picker (`ReportPage.tsx:928-937`):** `<LeafletMap onLocationSelect={handleMapLocationSelect}>`.
- **Submit Button (`ReportPage.tsx:996-1009`):** Submits report online or enqueues offline.
- **Post-Submit Inline Tracking (`ReportPage.tsx:1014-1055`) & AI Card (`ReportPage.tsx:1058-1147`):** Rendered inline below the form.
- **Gaps:** No dedicated `/track/:id` route (refreshing `/report` loses tracking); no `/my-reports` link; no back button on page.

#### `/map` — `MapPage.tsx`
- **Top-left Back Button (`MapPage.tsx:226-232`):** `<Link to="/">` -> `/` (`HomePage`).
- **Refresh Button (`MapPage.tsx:264-276`):** Calls `loadReports(statusFilter)`.
- **Filter Chips (`MapPage.tsx:286-295`):** `All`, `Pending`, `Accepted`, `In Progress`, `Rescued`.
- **EmptyState Reset (`MapPage.tsx:327-332`):** Sets filter to `All`.
- **List Drawer Button (`MapPage.tsx:357-364`):** Opens `BottomSheet` (`MapPage.tsx:476-523`) where each report item (`MapPage.tsx:484-519`) sets `selectedId` and closes sheet.
- **Bottom Sheet Primary CTA (`MapPage.tsx:444-455`):**
  - If `isVolunteerOrAbove`: `navigate('/volunteer')` ("Start Rescue") — **drops `activeReport.id` context** (does not open `/cases/:id` or pass report ID).
  - If `!isVolunteerOrAbove`: `navigate('/report')` ("Report an animal").
- **Gaps:** No link to `/track/:id` for a selected case; `Layout` header/footer remain active around `h-[calc(100vh-4rem)]` (`MapPage.tsx:204`), pushing footer below fold.

#### `/volunteer` — `VolunteerDashboardPage.tsx`
- **Unverified / Public View (`!isVolunteerOrAbove`, `VolunteerDashboardPage.tsx:480-601`):**
  - `Sign In` CTA (`VolunteerDashboardPage.tsx:488-493`): `<Link to="/auth">` (shown only when `!user`).
  - Volunteer/Org Registration Form (`VolunteerDashboardPage.tsx:530-600`): **Rendered and submittable even when `!user`** (`registerVolunteer(undefined, ...)` at `L392` fails without auth token). `regPending` (`L71, L516-L521`) is ephemeral local state—not persisted across reloads.
- **Verified View (`isVolunteerOrAbove`, `VolunteerDashboardPage.tsx:603-1109`):**
  - `Use my GPS` (`VolunteerDashboardPage.tsx:615-623`), `Refresh queue` (`VolunteerDashboardPage.tsx:671-680`).
  - `<LeafletMap>` (`VolunteerDashboardPage.tsx:685-690`): **Missing `onMarkerClick`**—clicking map pins does nothing.
  - `<SlideToAccept>` (`VolunteerDashboardPage.tsx:816-826`): Accepts `Pending` case.
  - `AI Override Toggle` (`VolunteerDashboardPage.tsx:833-843`) + `Submit override` / `Confirm AI` (`VolunteerDashboardPage.tsx:1004-1025`).
  - Status buttons (`VolunteerDashboardPage.tsx:873-908`): `Mark In Progress`, `Mark Rescued`, `Mark Cancelled` (for `Accepted`/`In Progress`).
  - Duplicate buttons (`VolunteerDashboardPage.tsx:1065-1094`): `Merge` / `Unmerge`.
- **Gaps:** No On-duty toggle, no live location sharing toggle, no `useRealtimeReports` live alerts, no `/cases/:id` detail/brief, no `/my-cases` view, no `/admin` link for `role === 'admin'`.

#### `/auth` — `AuthPage.tsx`
- **Signed-in View (`AuthPage.tsx:53-106`):**
  - `Sign out` `PillButton` (`AuthPage.tsx:81-94`).
  - **Dead-end:** No redirect after `signIn`/`signUp` (`AuthPage.tsx:34, L46`) and no "Go to Home / Dashboard" button when signed in.
- **Signed-out View (`AuthPage.tsx:108-253`):**
  - Submit `PillButton` (`AuthPage.tsx:219-233`), Mode Switch `PillButton` (`AuthPage.tsx:235-248`).
  - **Role mismatch:** `signUp` (`AuthPage.tsx:166-183`) lets user select `volunteer`/`organization` into `user_metadata`, but `AuthContext.tsx:8` reads `app_metadata.role` (default `public_user`).

#### `/design` — `DesignSystemPage.tsx`
- Showcase page with local-state demos (`Theme`, `Language`, `Toast`, `Chip`, `CaseCard`, `SlideToAccept`, `FloatingBottomNav`, `BottomSheet`).
- **Dead button:** `EmptyState` `PillButton` "Expand search radius" (`DesignSystemPage.tsx:274`) has **no `onClick` handler**.
- **Missing back navigation:** No back link on page.

---

## b) Mermaid Flowcharts

### Flowchart 1: CURRENT Navigation

```mermaid
flowchart TD
    Wildcard["* (Unknown URL)"] -->|Navigate replace| Home["/ (HomePage)"]
    Root["/ (Entry)"] --> Home

    subgraph GlobalChrome["Layout Header & Footer (hidden on /welcome)"]
        NavLogo["Logo -> /"]
        NavHow["How it works -> /#how-it-works (raw a reload)"]
        NavMap["Live Map -> /map"]
        NavVol["Volunteer Dashboard -> /volunteer (NO ROLE GUARD)"]
        NavWel["Welcome -> /welcome"]
        NavRep["Report CTA -> /report (hidden <640px)"]
        NavAuth["Sign In -> /auth / Sign Out (desktop only; mobile always Sign In)"]
        NavDes["Design System -> /design (mobile drawer + footer)"]
    end

    Home -->|Hero / Report CTA| Report["/report (ReportPage)"]
    Home -->|Hero / Map Preview / View All| Map["/map (MapPage)"]
    Home -->|Dark CTA Band| Volunteer["/volunteer (VolunteerDashboardPage)"]
    Home -.->|Urgent Cards: DEAD| Home

    Welcome["/welcome (WelcomePage)"] -->|Back Pill| Home
    Welcome -->|Tap or Swipe Up Orb| Report
    Welcome -->|Explore Map| Map

    Report -->|Submit Online/Offline| ReportInline["Inline Status & AI Card (no /track/:id)"]

    Map -->|Back Chevron| Home
    Map -->|CTA if public_user| Report
    Map -->|CTA if isVolunteerOrAbove - drops case ID| Volunteer

    Volunteer -->|If !user & !isVolunteerOrAbove| Auth["/auth (AuthPage)"]
    Volunteer -->|If !isVolunteerOrAbove: Reg Form| RegPending["Inline Pending Notice (ephemeral)"]
    Volunteer -->|If isVolunteerOrAbove| Queue["Nearby Queue + Map (no onMarkerClick)"]

    Auth -->|Sign In / Sign Up| AuthSignedIn["Signed-In Card (DEAD END: no redirect/CTA)"]
    AuthSignedIn -->|Sign Out| Auth

    Design["/design (DesignSystemPage)"] -.->|EmptyState Button: DEAD| Design
    Design -.->|FloatingBottomNav: local state only| Design
```

### Flowchart 2: TARGET Navigation

```mermaid
flowchart TD
    Entry["/ (Entry Gate)"] -->|First visit: !localStorage.pawrescue_seen_welcome| Welcome["/welcome (Splash / Onboarding)"]
    Entry -->|Returning visit| RoleHome{"Role / Auth Check"}

    Welcome -->|Set seen_welcome & Continue as Citizen| CitizenHome["/home (Citizen Home)"]
    Welcome -->|Swipe Up / Report Now| Report["/report (Report Wizard)"]
    Welcome -->|Volunteer / Org Sign Up| AuthVol["/auth?mode=signup&role=volunteer"]
    Welcome -->|Sign In| Auth["/auth"]
    CitizenHome -->|Revisit Welcome link| Welcome

    RoleHome -->|public_user or anon| CitizenHome
    RoleHome -->|volunteer / org (pending)| PendingVerif["/volunteer/pending (Pending Verification)"]
    RoleHome -->|volunteer / org (verified)| VolHome["/volunteer (Volunteer Home)"]
    RoleHome -->|admin| AdminHome["/admin (Admin Home)"]

    subgraph ReporterFlow["Reporter Flow (Citizen / Anon)"]
        CitizenHome -->|Report Animal| Report
        Report --> Step1["Step 1: Photo"]
        Step1 --> Step2["Step 2: Location (GPS/Search/Pin)"]
        Step2 --> Step3["Step 3: Details & Voice"]
        Step3 --> Step4["Step 4: Review + AI Rescue Brief"]
        Step4 -->|Submit Online| SubmitOK["Success -> /track/:id"]
        Step4 -->|Submit Offline| OfflineQ["Queued Offline -> Sync when online"]
        SubmitOK --> TrackPage["/track/:id (Live Tracking)"]
        CitizenHome -->|My Reports| MyReports["/my-reports"]
        MyReports -->|Select Report| TrackPage
        CitizenHome -->|Explore Map| LiveMap["/map (Live Map)"]
        LiveMap -->|Select Report| TrackPage
    end

    subgraph VolunteerFlow["Volunteer Flow"]
        AuthVol -->|Submit Application| PendingVerif
        PendingVerif -->|Admin Approves| VolHome
        VolHome -->|Toggle On-Duty & Share Location| VolHome
        VolHome -->|Live Alert / Select Case| CaseDetail["/cases/:id (Case Detail & Rescue Brief)"]
        LiveMap -->|Start Rescue (passes ID)| CaseDetail
        CaseDetail -->|Slide to Accept| InProgress["In Progress -> Mark Rescued"]
        VolHome -->|My Cases| MyCases["/my-cases"]
        MyCases -->|Open Case| CaseDetail
        VolHome -->|View Map| LiveMap
    end

    subgraph AdminFlow["Admin Flow"]
        Auth -->|Admin Sign In| AdminHome
        AdminHome -->|Verification Queue: Approve / Reject| VolVerify["Approve/Reject Volunteer"]
        AdminHome -->|Live Cases Overview| CaseDetail
        AdminHome -->|Basic Stats| AdminHome
    end
```

---

## c) Screen-to-Screen Transition Table

| From Screen | Action | To Screen | Condition (role/auth/online/offline) | Status |
| --- | --- | --- | --- | --- |
| `/` (`App.tsx`) | Initial visit | `/welcome` (Splash) | First visit (`!localStorage`) | **missing** (loads `HomePage` directly) |
| `/` (`HomePage.tsx`) | Click "Report an animal" | `/report` | Any | **works** |
| `/` (`HomePage.tsx`) | Click "View live map" / "Explore live map" / "View all" | `/map` | Any | **works** |
| `/` (`HomePage.tsx`) | Click Urgent Case card | `/track/:id` or `/map` | Any | **broken** (cards are non-interactive `<article>`) |
| `/` (`HomePage.tsx`) | Click "Join as Volunteer" | `/volunteer` | Any | **works** |
| `/welcome` (`WelcomePage.tsx`) | Click top-left Back/PawRescue pill | `/` | Any | **works** |
| `/welcome` (`WelcomePage.tsx`) | Click or swipe up REPORT orb | `/report` | Any | **works** |
| `/welcome` (`WelcomePage.tsx`) | Click "Explore Map" | `/map` | Any | **works** |
| `/welcome` (`WelcomePage.tsx`) | Click Sign In / Volunteer Sign Up | `/auth` | Unauthenticated | **missing** |
| Any (`Layout.tsx`) | Click "How it works" in desktop nav | `/#how-it-works` | On non-`/` route | **broken** (raw `<a>` causes full reload) |
| Any (`Layout.tsx`) | Click "Volunteer Dashboard" in nav | `/volunteer` | Unauthenticated / `public_user` | **broken** (no role guard; visible to all) |
| Any (`Layout.tsx`) | Click "Sign In" in mobile drawer | `/auth` | Authenticated (`user !== null`) | **broken** (shows Sign In instead of Sign Out) |
| Any (`Layout.tsx`) | Click "Design System" in mobile drawer / footer | `/design` | Production users | **works** (should be dev-only/removed) |
| `/report` (`ReportPage.tsx`) | Click step indicator (`01`..`04`) | Wizard step change | Any | **missing** (static labels; single-page form) |
| `/report` (`ReportPage.tsx`) | Submit report | `/track/:id` | Online | **missing** (renders inline; no `/track/:id` route) |
| `/report` (`ReportPage.tsx`) | Submit report | Offline queue | Offline | **works** |
| `/report` (`ReportPage.tsx`) | Navigate to "My Reports" | `/my-reports` | Authenticated / local history | **missing** |
| `/map` (`MapPage.tsx`) | Click Back chevron | `/` | Any | **works** |
| `/map` (`MapPage.tsx`) | Click "Report an animal" CTA | `/report` | `!isVolunteerOrAbove` | **works** |
| `/map` (`MapPage.tsx`) | Click "Start Rescue" CTA | `/cases/:id` (currently `/volunteer`) | `isVolunteerOrAbove` | **broken** (goes to `/volunteer` without case ID) |
| `/volunteer` (`VolunteerDashboardPage.tsx`) | Submit registration form | Pending verification state | `!user` (unauthenticated) | **broken** (form enabled without auth; fails API) |
| `/volunteer` (`VolunteerDashboardPage.tsx`) | Click map marker | Select case in queue | `isVolunteerOrAbove` | **broken** (`onMarkerClick` not wired) |
| `/volunteer` (`VolunteerDashboardPage.tsx`) | Toggle On-Duty / Share Location | Update volunteer availability | `isVolunteerOrAbove` | **missing** |
| `/volunteer` (`VolunteerDashboardPage.tsx`) | Open Case Detail / My Cases | `/cases/:id` / `/my-cases` | `isVolunteerOrAbove` | **missing** |
| `/auth` (`AuthPage.tsx`) | Sign In / Sign Up success | Role Home (`/home`, `/volunteer`, `/admin`) | Authenticated | **broken** (dead-end on `/auth` card) |
| `/admin` | Manage Volunteer Queue / Cases / Stats | `/admin` | `role === 'admin'` | **missing** (route & page do not exist) |
| `/design` (`DesignSystemPage.tsx`) | Click "Expand search radius" | Expand radius | Any | **broken** (no `onClick` handler) |

---

## d) Inconsistencies & Planned Fixes

| # | Inconsistency / Gap | Location | Severity | Planned Fix |
| --- | --- | --- | --- | --- |
| 1 | **No route-level auth/role guards** — `/volunteer`, `/admin` (missing), etc. have no `ProtectedRoute` / `RequireRole`. | `App.tsx:36-45` | **Critical** | Add `RequireAuth` and `RequireRole` route wrappers; redirect unauthorized users to `/auth` or `/home`. |
| 2 | **Volunteer registration form submittable while signed out** — calls `registerVolunteer(undefined, ...)` without token; pending state is ephemeral. | `VolunteerDashboardPage.tsx:392, 501-601` | **Critical** | Require sign-in before showing registration form; persist/fetch `pending_verification` status from backend profile and route to `/volunteer/pending`. |
| 3 | **Auth dead-end & role metadata mismatch** — `/auth` never redirects after login/signup; `signUp` writes `user_metadata.role` while `extractRole` reads `app_metadata.role`. | `AuthPage.tsx:34, 46, 53-106`, `AuthContext.tsx:8` | **Critical** | Redirect on auth success based on `role` (or `redirectTo` query param) + add "Continue to Dashboard" CTA on signed-in card; trigger volunteer onboarding if `selectedRole !== 'public_user'`. |
| 4 | **Missing Admin Portal (`/admin`)** — no UI for admins to approve/reject pending volunteers, view all live cases, or see stats. | `App.tsx` (absent) | **Critical** | Create `AdminDashboardPage` at `/admin` guarded by `role === 'admin'` with Verification Queue, Live Cases Overview, and Stats. |
| 5 | **Missing Tracking (`/track/:id`), My Reports (`/my-reports`), Case Detail (`/cases/:id`), My Cases (`/my-cases`)** — post-submit tracking is ephemeral on `/report`, and `/map` drops selected case ID when navigating to `/volunteer`. | `App.tsx`, `ReportPage.tsx:1014-1055`, `MapPage.tsx:448-450` | **High** | Add `/track/:id`, `/my-reports`, `/cases/:id`, `/my-cases` routes; redirect `/report` submit to `/track/:id` and `/map` "Start Rescue" to `/cases/:id`. |
| 6 | **Missing Splash Gate on `/` & Auth CTA on `/welcome`** — returning users never skip splash automatically if `/welcome` is entry, and `/welcome` has no Sign In / Volunteer Sign Up link. | `App.tsx:37-38`, `WelcomePage.tsx` | **High** | Gate `/` via `localStorage.getItem('pawrescue_seen_welcome')` to show `/welcome` on first visit and `/home` on return, with a "Welcome" link to revisit. Add Sign In / Volunteer Sign Up link on `/welcome`. |
| 7 | **Mobile drawer shows Sign In when authenticated & hides Sign Out** — mobile menu always renders `<NavLink to="/auth">Sign In</NavLink>` and lacks Sign Out. | `Layout.tsx:122-139, 196-202` | **High** | Conditionally render Sign Out button inside mobile drawer when `user` is truthy, matching desktop header. |
| 8 | **Volunteer Dashboard missing On-Duty toggle, location sharing, and live alerts** — no `useRealtimeReports` subscription and no `onMarkerClick` on map. | `VolunteerDashboardPage.tsx:685-690` | **High** | Add On-Duty & live location sharing toggles, subscribe to `useRealtimeReports` for live alerts, and wire `onMarkerClick` to highlight/open the case. |
| 9 | **`ReportPage` is a single-page form instead of a 4-step wizard with Review/AI Rescue Brief** — step labels are non-interactive and AI triage only runs after submit. | `ReportPage.tsx:582-587, 629-1010` | **Medium** | Convert into a true 4-step wizard (`Photo -> Location -> Details/Voice -> Review + AI Rescue Brief`) with Next/Back controls. |
| 10 | **`FloatingBottomNav` is unused in app shell** — implemented and exported, but only used in `DesignSystemPage`. | `FloatingBottomNav.tsx`, `Layout.tsx` | **Medium** | Mount `FloatingBottomNav` in `Layout.tsx` on mobile (`md:hidden`) with role-appropriate primary tabs. |
| 11 | **Desktop nav `Volunteer Dashboard` exposed to all roles & `How it works` uses raw `<a>`** — causes full-page reload from other routes and confuses citizens. | `Layout.tsx:59-64, 77-88` | **Medium** | Replace `<a href="/#how-it-works">` with `<Link to="/#how-it-works">` + scroll effect; gate `Volunteer Dashboard` / `Admin` nav links by role. |
| 12 | **Urgent Cases cards on `HomePage` are non-interactive** — clicking a card does nothing. | `HomePage.tsx:372-403` | **Low** | Wrap cards in `<Link to={...}>` (to `/map` or `/track/:id`). |
| 13 | **`/design` exposed in production nav & has dead `EmptyState` button** — `DesignSystemPage` linked in mobile drawer and footer; `Expand search radius` button has no `onClick`. | `Layout.tsx:190, 215`, `DesignSystemPage.tsx:274` | **Low** | Gate `/design` behind `import.meta.env.DEV` (or remove from primary nav) and wire `onClick` on the demo `EmptyState` button. |
