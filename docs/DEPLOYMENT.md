# PawRescue Deployment Guide (Free-Tier Stack)

This guide covers deploying PawRescue on a zero-cost / free-tier stack:
- **Database, Auth & Storage:** Supabase (Free tier)
- **Backend API:** Render Web Service using Docker (`render.yaml`)
- **Frontend PWA:** Vercel (`frontend/vercel.json`)
- **CI/CD:** GitHub Actions (`.github/workflows/deploy.yml`)

---

## 1. Supabase Setup (Database, RPCs, Storage)

1. Create a new project in [Supabase](https://supabase.com/).
2. Open the **SQL Editor** (or use the Supabase CLI `supabase db push`) and apply all migrations in `supabase/migrations/` in exact numeric order:
   1. `0001_initial_schema.sql`
   2. `0002_rls_policies.sql`
   3. `0003_seed_priority_config.sql`
   4. `0004_duplicate_rpc.sql`
   5. `0005_create_report_rpc.sql`
   6. `0006_nearby_and_dispatch_rpcs.sql`
   7. `0007_status_and_hitl_rpcs.sql`
3. **Storage Bucket:**
   - In **Storage**, create a bucket named `rescue-photos` (or match the bucket name configured in your environment) for citizen-uploaded animal photos.
   - Configure bucket policies to allow authenticated/anonymous uploads as required by your RLS setup and public/signed read access for volunteers.
4. **Collect Credentials** (from **Project Settings -> API**):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (backend only — never expose to the frontend)
   - `SUPABASE_JWT_SECRET` (from **Project Settings -> API -> JWT Settings**)

---

## 2. Backend Deployment (Render Docker)

1. Connect your GitHub repository to [Render](https://render.com/) and create a **Blueprint** using the root `render.yaml` file.
2. Render provisions the `pawrescue-api` web service using `backend/Dockerfile` (`python:3.12-slim` + `uv` + non-root `appuser`).
3. Set the secret environment variables marked `sync: false` in `render.yaml`:
   - `CORS_ORIGINS`: Your deployed Vercel frontend URL (e.g. `https://pawrescue.vercel.app`)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_JWT_SECRET`
4. Verify the deployment by checking `GET https://<your-render-service>.onrender.com/api/health` (configured as `healthCheckPath: /api/health`).

---

## 3. Frontend PWA Deployment (Vercel)

1. Import the repository in [Vercel](https://vercel.com/) and set the **Root Directory** to `frontend`.
2. Vercel automatically reads `frontend/vercel.json` for:
   - SPA fallback rewrites (`/(.*) -> /index.html`)
   - Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`)
3. Configure **Environment Variables** in Vercel:
   - `VITE_API_BASE_URL`: Your Render backend URL (e.g. `https://pawrescue-api.onrender.com`)
   - `VITE_SUPABASE_URL`: Your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY`: Your Supabase anon key
4. Deploy and confirm the PWA loads and connects to the backend.
5. Update `CORS_ORIGINS` on Render to include the final Vercel production domain.

---

## 4. Automated CI/CD (`.github/workflows/deploy.yml`)

Pushing a version tag (`v*`, e.g. `v1.0.0`) or triggering **Actions -> Deploy PawRescue -> Run workflow** deploys both the frontend and backend.

Configure these **GitHub Repository Secrets**:
- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`
- `VITE_API_BASE_URL`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `RENDER_DEPLOY_HOOK_URL` (from Render **Service Settings -> Deploy Hook**)

---

## 5. Local Development with Docker Compose

1. Copy `.env.example` to `.env` and fill in your Supabase credentials:
   ```bash
   cp .env.example .env
   ```
2. Start the local stack (`backend` on `:5000`, `frontend` Vite dev server on `:5173`):
   ```bash
   docker compose up --build
   ```

---

## 6. AI Model Sizes & Free-Tier Memory Guidance

Per [ADR-002](decisions/ADR-002-lazy-loaded-cpu-ai-triage.md), PawRescue uses CPU-friendly, lazy-loaded models with graceful fallback (`degraded_manual_triage`) so citizen reports are never dropped:

| Component | Approximate Weight / Disk Size | Notes |
| --- | --- | --- |
| `yolov8n.pt` (Ultralytics YOLOv8 Nano) | ~6 MB | Fast CPU object detection for animal presence/bounding box |
| `CLIP ViT-B/32` (`open_clip`) | ~350–600 MB | Image embeddings for severity cues & duplicate detection |
| PyTorch + ML runtime overhead | ~400–700 MB+ RAM | Loaded in memory alongside model weights on first inference |

### Cold-Start & Free-Tier Recommendations
- **512 MB RAM hosts (e.g. Render Free Tier):** Keep `AI_ENABLED=false` (the default in `render.yaml` and `backend/Dockerfile` `INSTALL_AI=false`). Loading PyTorch + CLIP ViT-B/32 in 512 MB RAM will trigger an out-of-memory (OOM) kill on first inference. With `AI_ENABLED=false`, the API boots quickly, stays well under 512 MB, and marks reports for manual triage.
- **>= 1 GB–2 GB RAM hosts (e.g. Render Starter/Standard, Fly.io 1 GB+):** Build with `--build-arg INSTALL_AI=true` and set `AI_ENABLED=true`. Models load lazily on the **first** AI request rather than at boot, so `/api/health` passes immediately while the first triage request incurs a one-time cold-start delay (typically 10–30 s on CPU) to download/load weights.
- **Gunicorn Concurrency:** `backend/Dockerfile` runs `gunicorn -w 1 -k gthread --threads 4` (a single worker process) specifically to avoid multiplying model memory across worker processes.
