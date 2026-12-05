# ADR-003: Privacy Enforcement via Coarse Location & PostgreSQL RLS

- **Status:** Accepted
- **Date:** 2026-12-05
- **Context:** Exposing exact street-animal coordinates and reporter phone numbers publicly risks animal harm (e.g., hostility/poaching) and reporter harassment.
- **Decision:** Compute and store `coarse_location` (rounded/jittered ~300–500 m) at write time. Public queries (`GET /api/reports` and public Supabase views/RLS) only expose `coarse_location` and omit reporter contact info. Exact `location` is restricted via RLS + API role checks to verified `volunteer`, `organization`, and `admin` users.
- **Consequences:** Privacy is guaranteed at the database and API layers, not merely hidden in React UI.
