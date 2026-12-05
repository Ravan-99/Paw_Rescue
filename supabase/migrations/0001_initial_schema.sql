-- PawRescue Initial Schema Migration
-- Extensions, core tables, spatial/vector indexes, coarse-location trigger, and public view.

-- 1. Required Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Shared Utility Trigger Function for updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 3. Organizations
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_email text,
  phone text,
  address text,
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'public_user'
    CHECK (role IN ('public_user', 'volunteer', 'organization', 'admin')),
  full_name text,
  phone text,
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  is_verified boolean NOT NULL DEFAULT false,
  language text NOT NULL DEFAULT 'en'
    CHECK (language IN ('en', 'bn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Reports
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  description text,
  species text,
  condition text NOT NULL
    CHECK (condition IN ('injured', 'sick', 'abandoned', 'needs_assistance')),
  severity real
    CHECK (severity IS NULL OR (severity >= 0 AND severity <= 1)),
  ai_confidence real
    CHECK (ai_confidence IS NULL OR (ai_confidence >= 0 AND ai_confidence <= 1)),
  is_ai_suggestion boolean NOT NULL DEFAULT true,
  location geography(Point, 4326) NOT NULL,
  coarse_location geography(Point, 4326) NOT NULL,
  address_label text,
  status text NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Accepted', 'In Progress', 'Rescued', 'Cancelled', 'Duplicate')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Trigger to compute coarse_location (~0.004 deg grid ≈ 400m + deterministic small jitter)
-- Ensures exact coordinates are never leaked via coarse_location.
CREATE OR REPLACE FUNCTION public.set_coarse_location()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  exact_geom geometry;
  exact_lat double precision;
  exact_lng double precision;
  grid_step double precision := 0.004;
  seed_hash integer;
  jitter_lat double precision;
  jitter_lng double precision;
  coarse_lat double precision;
  coarse_lng double precision;
BEGIN
  IF NEW.location IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS NULL THEN
    NEW.id := gen_random_uuid();
  END IF;

  exact_geom := NEW.location::geometry;
  exact_lng := ST_X(exact_geom);
  exact_lat := ST_Y(exact_geom);

  -- Snap to ~400m grid
  coarse_lat := round((exact_lat / grid_step)::numeric) * grid_step;
  coarse_lng := round((exact_lng / grid_step)::numeric) * grid_step;

  -- Add small deterministic jitter in [-0.0008, +0.0008] deg (~±90m) based on report id
  seed_hash := hashtext(NEW.id::text);
  jitter_lat := (((seed_hash & 255) - 127.5) / 127.5) * 0.0008;
  jitter_lng := ((((seed_hash >> 8) & 255) - 127.5) / 127.5) * 0.0008;

  coarse_lat := LEAST(90.0, GREATEST(-90.0, coarse_lat + jitter_lat));
  coarse_lng := LEAST(180.0, GREATEST(-180.0, coarse_lng + jitter_lng));

  NEW.coarse_location := ST_SetSRID(ST_MakePoint(coarse_lng, coarse_lat), 4326)::geography;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reports_set_coarse_location ON public.reports;
CREATE TRIGGER trg_reports_set_coarse_location
  BEFORE INSERT OR UPDATE OF location ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_coarse_location();

DROP TRIGGER IF EXISTS trg_reports_updated_at ON public.reports;
CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Report Images (with 512-d CLIP embeddings)
CREATE TABLE IF NOT EXISTS public.report_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  embedding vector(512),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Status History
CREATE TABLE IF NOT EXISTS public.status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  old_status text
    CHECK (old_status IS NULL OR old_status IN ('Pending', 'Accepted', 'In Progress', 'Rescued', 'Cancelled', 'Duplicate')),
  new_status text NOT NULL
    CHECK (new_status IN ('Pending', 'Accepted', 'In Progress', 'Rescued', 'Cancelled', 'Duplicate')),
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Rescue Assignments
CREATE TABLE IF NOT EXISTS public.rescue_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  volunteer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (report_id, volunteer_id)
);

-- 9. AI Feedback (Human-in-the-Loop overrides)
CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('species', 'condition', 'severity')),
  ai_value text,
  human_value text NOT NULL,
  volunteer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Duplicate Links
CREATE TABLE IF NOT EXISTS public.duplicate_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  duplicate_of uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  similarity real CHECK (similarity IS NULL OR (similarity >= 0 AND similarity <= 1)),
  distance_m real CHECK (distance_m IS NULL OR distance_m >= 0),
  status text NOT NULL DEFAULT 'candidate'
    CHECK (status IN ('candidate', 'confirmed', 'rejected')),
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (report_id <> duplicate_of),
  UNIQUE (report_id, duplicate_of)
);

-- 11. Priority Config (singleton)
CREATE TABLE IF NOT EXISTS public.priority_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  alpha real NOT NULL CHECK (alpha >= 0),
  beta real NOT NULL CHECK (beta >= 0),
  gamma real NOT NULL CHECK (gamma >= 0),
  tau_km real NOT NULL CHECK (tau_km > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_priority_config_updated_at ON public.priority_config;
CREATE TRIGGER trg_priority_config_updated_at
  BEFORE UPDATE ON public.priority_config
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 12. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  report_id uuid REFERENCES public.reports(id) ON DELETE CASCADE,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Indexes
CREATE INDEX IF NOT EXISTS idx_reports_location_gist
  ON public.reports USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_reports_coarse_location_gist
  ON public.reports USING GIST (coarse_location);

CREATE INDEX IF NOT EXISTS idx_reports_status_created_at
  ON public.reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_images_embedding_hnsw
  ON public.report_images USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_report_images_report_id
  ON public.report_images (report_id);

CREATE INDEX IF NOT EXISTS idx_status_history_report_id_created_at
  ON public.status_history (report_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rescue_assignments_volunteer_id
  ON public.rescue_assignments (volunteer_id);

CREATE INDEX IF NOT EXISTS idx_duplicate_links_report_id
  ON public.duplicate_links (report_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON public.notifications (user_id, is_read, created_at DESC);

-- 14. Public Reports View (privacy-safe: never exposes exact location, reporter_id, or contact info)
CREATE OR REPLACE VIEW public.public_reports_view AS
SELECT
  id,
  description,
  species,
  condition,
  severity,
  ai_confidence,
  is_ai_suggestion,
  coarse_location,
  address_label,
  status,
  created_at
FROM public.reports;

GRANT SELECT ON public.public_reports_view TO anon, authenticated;
