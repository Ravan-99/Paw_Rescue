# ADR-004: Configurable Priority Scoring & Backend Nominatim Proxy

- **Status:** Accepted
- **Date:** 2026-12-05
- **Context:** Rescue prioritization $S_{ij} = \alpha \cdot \text{severity}_i + \beta \cdot \ln(1 + \text{waiting\_time}_i) + \gamma \cdot \exp(-\text{distance}_{ij}/\tau)$ requires tunable weights, and Nominatim enforces strict rate limits (1 req/s) and custom `User-Agent` headers that browsers cannot reliably set.
- **Decision:** Store $\alpha, \beta, \gamma, \tau$ in the `priority_config` database table (with `.env` defaults). Route reverse-geocoding through `GET /api/geocode/reverse` with server-side rate limiting, caching, and a compliant `NOMINATIM_USER_AGENT`.
- **Consequences:** Weights can be tuned without redeploying code; Nominatim usage policy is respected centrally.
