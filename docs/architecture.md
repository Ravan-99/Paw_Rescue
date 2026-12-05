# PawRescue System Architecture

## High-Level Component Diagram

```mermaid
flowchart LR
    subgraph Client["Citizen & Volunteer PWA (React + Vite)"]
        UI["UI (EN / BN, Leaflet Map, Voice Input)"]
        Compress["Client Image Compression (<= 1 MB)"]
        SW["Service Worker + Offline Queue (IndexedDB)"]
        UI --> Compress
        UI --> SW
    end

    subgraph CloudAPI["Flask REST API (Docker / Render / Fly.io)"]
        API["Blueprints + Pydantic Validation + Rate Limiter"]
        AuthMW["Supabase JWT & Role Middleware"]
        AI["Lazy-Loaded AI Triage (YOLOv8n + CLIP ViT-B/32)"]
        Priority["Priority Scorer S_ij & Duplicate Matcher"]
        GeoProxy["Nominatim Reverse-Geocode Proxy"]
        API --> AuthMW
        API --> AI
        API --> Priority
        API --> GeoProxy
    end

    subgraph Supabase["Supabase Cloud"]
        Auth["Supabase Auth (public_user, volunteer, org, admin)"]
        Storage["Supabase Storage (report-images)"]
        PG["PostgreSQL + PostGIS + pgvector + RLS"]
        RT["Supabase Realtime (status & new-case events)"]
    end

    External["OpenStreetMap Tiles & Nominatim"]

    Client -->|Compressed Image Upload| Storage
    Client -->|REST JSON / Multipart| API
    Client <-->|WebSocket Live Status| RT
    Client -->|Map Tiles| External
    GeoProxy -->|Rate-Limited Reverse Geocode| External
    AuthMW -->|Verify JWT| Auth
    API -->|SQL / RPC / Embeddings| PG
    PG -->|Change Events| RT
```

## Key Architectural Principles
1. **Privacy by Construction:** Public map queries (`GET /api/reports`) read only `coarse_location` (~300–500 m jitter/rounding) and never select reporter contact fields, enforced both in PostgreSQL RLS/views and Flask serializers.
2. **Human-in-the-Loop AI:** YOLOv8n and CLIP ViT-B/32 run lazily in Flask, return confidence scores, and are always labelled `"AI suggestion"`. If AI fails or times out, reports still persist and enter manual triage.
3. **Offline-First & Low-Bandwidth:** Images are compressed client-side to `<= 1 MB` before upload; offline reports queue locally in IndexedDB and sync when connectivity returns.
