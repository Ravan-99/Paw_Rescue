# ADR-002: Lazy-Loaded CPU-Friendly AI Triage with Graceful Fallback

- **Status:** Accepted
- **Date:** 2026-12-05
- **Context:** Free-tier container hosts (Render/Railway/Fly.io) have tight RAM (512 MB–1 GB) and CPU-only execution, and cold starts fail if heavy ML models load at boot.
- **Decision:** Use lightweight `yolov8n.pt` (ultralytics) + `ViT-B/32` (`open_clip`) loaded lazily on first inference (and toggleable via `AI_ENABLED`). If models fail to load or time out, report submission still succeeds with `model_status: degraded_manual_triage`.
- **Consequences:** Fast Flask boot and health checks; higher latency on the very first AI request (documented cold-start behavior); zero dropped citizen reports during AI outages.
