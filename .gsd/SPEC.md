---
project: PawRescue
course: CSE-472 Cloud Computing (Group 7)
status: FINALIZED
version: 0.1.0
created: 2026-12-05
---

# PawRescue — Product & Technical Specification

> **Status: FINALIZED**

## 1. Problem & Goal
Injured, sick, or abandoned street animals frequently go untreated because citizens lack a central, low-friction way to reach nearby rescuers, duplicate reports waste volunteer time, and volunteers lack a principled way to prioritize cases.

PawRescue is an installable, offline-first Progressive Web App (PWA) backed by a Python Flask REST API and Supabase (PostgreSQL + PostGIS + pgvector + Auth + Storage + Realtime). Citizens report animals via photo, GPS/map pin, and text or Bangla/English voice input. AI pre-triages reports (species, condition, severity, duplicate detection, priority ranking) as **suggestions only**—verified human volunteers and organizations retain final authority.

## 2. Fixed Tech Stack
- **Frontend:** React.js (Vite) PWA, Service Worker (offline queue), Leaflet + OpenStreetMap, `i18next` (English + Bangla `bn`), Web Speech API (`bn-BD`, `en-US`), client-side image compression (`<= 1 MB`).
- **Backend:** Python 3.12 Flask REST API (app factory, blueprints, Pydantic validation, structured logging, request IDs, rate limiting).
- **Database & Cloud:** Supabase PostgreSQL with PostGIS (`geography(Point, 4326)`) + `pgvector` (`vector(512)`), Row Level Security (RLS), Supabase Storage, Supabase Auth (`public_user`, `volunteer`, `organization`, `admin`), Supabase Realtime.
- **AI Triage (Flask):** Pretrained `ultralytics` YOLO (animal presence + species) + `open_clip` / HF `ViT-B/32` (zero-shot condition/severity + 512-d image embeddings), lazy-loaded for free-tier memory constraints, with graceful fallback to manual triage.
- **Deployment & CI/CD:** Frontend on Vercel/Netlify; Flask backend in Docker on Render/Railway/Fly.io; GitHub Actions CI/CD; CodeRabbit PR reviews.

## 3. Core Requirements
| ID | Requirement | Acceptance Criteria |
|----|-------------|---------------------|
| REQ-01 | Animal Reporting & Voice Input | Citizen submits photo (compressed `<= 1 MB`), condition (`injured`, `sick`, `abandoned`, `needs_assistance`), description via text or Web Speech API (`bn-BD` / `en-US`). |
| REQ-02 | Geospatial Location & Geocoding | Browser GPS or manual Leaflet pin; Nominatim reverse-geocoding with rate limiting & User-Agent policy compliance. |
| REQ-03 | Privacy & Coarse Public Map | Public `GET /api/reports` returns coarse location (~300–500 m jitter/rounding) and never exposes reporter contact info; exact coordinates restricted to verified volunteers/admins via RLS + API. |
| REQ-04 | AI Triage & Graceful Degradation | YOLO detects animal presence/species; CLIP estimates condition/severity `[0,1]` with confidence labelled `"AI suggestion"`. If AI fails/times out, report still saves and enters manual triage. |
| REQ-05 | Duplicate Detection | Cosine similarity on 512-d CLIP embeddings (`pgvector`) + PostGIS geo-radius within configurable time window flags candidate duplicates in `duplicate_links`. |
| REQ-06 | Priority Scoring ($S_{ij}$) | $S_{ij} = \alpha \cdot \text{severity}_i + \beta \cdot \ln(1 + \text{waiting\_time\_i}) + \gamma \cdot \exp(-\text{distance}_{ij} / \tau)$ with $\alpha, \beta, \gamma, \tau$ stored in `priority_config` table/env. |
| REQ-07 | Volunteer Coordination & Status Tracking | Volunteer/org registration + admin verification; `ST_DWithin` nearby ranked dashboard; `Pending -> Accepted -> In Progress -> Rescued` (+ `Cancelled`, `Duplicate`) with `status_history` and Realtime updates. |
| REQ-08 | Human-in-the-Loop Feedback | Volunteers override AI species/condition/severity and merge/unmerge duplicates; corrections saved in `ai_feedback`. |
| REQ-09 | Offline-First PWA | Reports created offline queue in IndexedDB/localStorage and auto-sync when online. |
| REQ-10 | Evaluation & Documentation | Macro-F1 vs no-AI baseline, duplicate precision/recall, median report-to-acceptance time, load test report, SUS questionnaire & scoring script, live deployed URLs. |
