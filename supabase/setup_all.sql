-- PawRescue Complete Idempotent Database Setup (Migrations 0001 - 0010)
-- Safe to run in Supabase SQL Editor on a fresh project or re-run idempotently.

-- Migration: 0001_initial_schema.sql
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

-- Trigger to compute coarse_location (~0.004 deg grid â‰ˆ 400m + deterministic small jitter)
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

  -- Add small deterministic jitter in [-0.0008, +0.0008] deg (~Â±90m) based on report id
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
DROP VIEW IF EXISTS public.public_reports_view CASCADE;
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


-- Migration: 0002_rls_policies.sql
-- PawRescue Row Level Security (RLS) & Storage Policies

-- 1. Enable RLS on every table
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescue_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.priority_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- 1b. Explicit table privileges (Postgres checks GRANT before RLS; never grant anon access to raw reports)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

GRANT SELECT ON public.organizations TO anon, authenticated;
GRANT INSERT, UPDATE ON public.organizations TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
REVOKE INSERT, UPDATE ON public.reports FROM authenticated;
GRANT SELECT ON public.reports TO authenticated;
GRANT SELECT, INSERT ON public.report_images TO authenticated;
GRANT SELECT, INSERT ON public.status_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.rescue_assignments TO authenticated;
GRANT SELECT, INSERT ON public.ai_feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.duplicate_links TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.priority_config TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;

-- 2. Helper Functions
CREATE OR REPLACE FUNCTION public.is_verified_rescuer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_verified = true
      AND p.role IN ('volunteer', 'organization', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
  );
$$;

-- 3. Prevent self-promotion on profiles (role / is_verified)
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  -- Allow privileged migrations / service_role (no auth.uid()) or admins
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Only admins can change profile role';
  END IF;

  IF NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
    RAISE EXCEPTION 'Only admins can change verification status';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- 4. Organizations Policies
DROP POLICY IF EXISTS organizations_select_verified_or_admin ON public.organizations;
CREATE POLICY organizations_select_verified_or_admin
  ON public.organizations
  FOR SELECT
  TO anon, authenticated
  USING (is_verified = true OR public.is_admin());

DROP POLICY IF EXISTS organizations_insert_authenticated ON public.organizations;
CREATE POLICY organizations_insert_authenticated
  ON public.organizations
  FOR INSERT
  TO authenticated
  WITH CHECK (is_verified = false OR public.is_admin());

DROP POLICY IF EXISTS organizations_admin_update ON public.organizations;
CREATE POLICY organizations_admin_update
  ON public.organizations
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS organizations_admin_delete ON public.organizations;
CREATE POLICY organizations_admin_delete
  ON public.organizations
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5. Profiles Policies
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND role IN ('public_user', 'volunteer', 'organization')
    AND is_verified = false
  );

DROP POLICY IF EXISTS profiles_update_own_or_admin ON public.profiles;
CREATE POLICY profiles_update_own_or_admin
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- 6. Reports Policies
-- Public/authenticated can insert own report; ONLY verified rescuers/admins or reporter can SELECT raw rows.
DROP POLICY IF EXISTS reports_insert_own ON public.reports;
CREATE POLICY reports_insert_own
  ON public.reports
  FOR INSERT
  TO authenticated
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS reports_select_rescuer_or_reporter ON public.reports;
CREATE POLICY reports_select_rescuer_or_reporter
  ON public.reports
  FOR SELECT
  TO authenticated
  USING (public.is_verified_rescuer() OR reporter_id = auth.uid());

DROP POLICY IF EXISTS reports_update_rescuer ON public.reports;
CREATE POLICY reports_update_rescuer
  ON public.reports
  FOR UPDATE
  TO authenticated
  USING (public.is_verified_rescuer())
  WITH CHECK (public.is_verified_rescuer());

DROP POLICY IF EXISTS reports_delete_admin ON public.reports;
CREATE POLICY reports_delete_admin
  ON public.reports
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7. Report Images Policies
DROP POLICY IF EXISTS report_images_select_public ON public.report_images;
CREATE POLICY report_images_select_public
  ON public.report_images
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS report_images_insert_reporter_or_rescuer ON public.report_images;
CREATE POLICY report_images_insert_reporter_or_rescuer
  ON public.report_images
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_verified_rescuer()
    OR EXISTS (
      SELECT 1 FROM public.reports r
      WHERE r.id = report_id AND r.reporter_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS report_images_delete_admin ON public.report_images;
CREATE POLICY report_images_delete_admin
  ON public.report_images
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 8. Status History Policies
DROP POLICY IF EXISTS status_history_select_rescuer_or_reporter ON public.status_history;
CREATE POLICY status_history_select_rescuer_or_reporter
  ON public.status_history
  FOR SELECT
  TO authenticated
  USING (
    public.is_verified_rescuer()
    OR EXISTS (
      SELECT 1 FROM public.reports r
      WHERE r.id = report_id AND r.reporter_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS status_history_insert_rescuer ON public.status_history;
CREATE POLICY status_history_insert_rescuer
  ON public.status_history
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_verified_rescuer() AND changed_by = auth.uid());

-- 9. Rescue Assignments Policies
DROP POLICY IF EXISTS rescue_assignments_select_rescuer ON public.rescue_assignments;
CREATE POLICY rescue_assignments_select_rescuer
  ON public.rescue_assignments
  FOR SELECT
  TO authenticated
  USING (public.is_verified_rescuer());

DROP POLICY IF EXISTS rescue_assignments_insert_rescuer ON public.rescue_assignments;
CREATE POLICY rescue_assignments_insert_rescuer
  ON public.rescue_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_verified_rescuer() AND volunteer_id = auth.uid());

DROP POLICY IF EXISTS rescue_assignments_update_own_or_admin ON public.rescue_assignments;
CREATE POLICY rescue_assignments_update_own_or_admin
  ON public.rescue_assignments
  FOR UPDATE
  TO authenticated
  USING ((public.is_verified_rescuer() AND volunteer_id = auth.uid()) OR public.is_admin())
  WITH CHECK ((public.is_verified_rescuer() AND volunteer_id = auth.uid()) OR public.is_admin());

DROP POLICY IF EXISTS rescue_assignments_delete_admin ON public.rescue_assignments;
CREATE POLICY rescue_assignments_delete_admin
  ON public.rescue_assignments
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 10. AI Feedback Policies
DROP POLICY IF EXISTS ai_feedback_select_rescuer ON public.ai_feedback;
CREATE POLICY ai_feedback_select_rescuer
  ON public.ai_feedback
  FOR SELECT
  TO authenticated
  USING (public.is_verified_rescuer());

DROP POLICY IF EXISTS ai_feedback_insert_rescuer ON public.ai_feedback;
CREATE POLICY ai_feedback_insert_rescuer
  ON public.ai_feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_verified_rescuer() AND volunteer_id = auth.uid());

-- 11. Duplicate Links Policies
DROP POLICY IF EXISTS duplicate_links_select_rescuer ON public.duplicate_links;
CREATE POLICY duplicate_links_select_rescuer
  ON public.duplicate_links
  FOR SELECT
  TO authenticated
  USING (public.is_verified_rescuer());

DROP POLICY IF EXISTS duplicate_links_insert_rescuer ON public.duplicate_links;
CREATE POLICY duplicate_links_insert_rescuer
  ON public.duplicate_links
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_verified_rescuer());

DROP POLICY IF EXISTS duplicate_links_update_rescuer ON public.duplicate_links;
CREATE POLICY duplicate_links_update_rescuer
  ON public.duplicate_links
  FOR UPDATE
  TO authenticated
  USING (public.is_verified_rescuer())
  WITH CHECK (public.is_verified_rescuer());

-- 12. Priority Config Policies
DROP POLICY IF EXISTS priority_config_select_authenticated ON public.priority_config;
CREATE POLICY priority_config_select_authenticated
  ON public.priority_config
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS priority_config_admin_insert ON public.priority_config;
CREATE POLICY priority_config_admin_insert
  ON public.priority_config
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS priority_config_admin_update ON public.priority_config;
CREATE POLICY priority_config_admin_update
  ON public.priority_config
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS priority_config_admin_delete ON public.priority_config;
CREATE POLICY priority_config_admin_delete
  ON public.priority_config
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 13. Notifications Policies
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_insert_rescuer_or_admin ON public.notifications;
CREATE POLICY notifications_insert_rescuer_or_admin
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_verified_rescuer() OR public.is_admin());

-- 14. Supabase Storage Bucket & Policies for report-images (<= 1 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'report-images',
  'report-images',
  true,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS storage_report_images_public_read ON storage.objects;
CREATE POLICY storage_report_images_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'report-images');

DROP POLICY IF EXISTS storage_report_images_authenticated_upload ON storage.objects;
CREATE POLICY storage_report_images_authenticated_upload
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'report-images' AND owner = auth.uid());

DROP POLICY IF EXISTS storage_report_images_owner_or_admin_delete ON storage.objects;
CREATE POLICY storage_report_images_owner_or_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'report-images'
    AND (owner = auth.uid() OR public.is_admin())
  );

-- ============================================================================
-- Migration: 0003_seed_priority_config.sql
-- ============================================================================
-- PawRescue Default Priority Scoring Configuration Seed
-- S_ij = alpha * severity_i + beta * ln(1 + waiting_time_i) + gamma * exp(-distance_ij / tau_km)

INSERT INTO public.priority_config (id, alpha, beta, gamma, tau_km)
VALUES (1, 0.50, 0.30, 0.20, 5.0)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- Migration: 0004_duplicate_rpc.sql
-- ============================================================================
-- PawRescue Duplicate Candidate Search RPC
-- Combines pgvector cosine similarity on report_images.embedding with PostGIS ST_DWithin on reports.location.

CREATE OR REPLACE FUNCTION public.find_duplicate_candidates(
  query_embedding vector(512),
  query_lat double precision,
  query_lng double precision,
  radius_meters double precision DEFAULT 500.0,
  similarity_threshold double precision DEFAULT 0.85,
  window_hours integer DEFAULT 48
)
RETURNS TABLE (
  report_id uuid,
  similarity real,
  distance_m real
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    r.id AS report_id,
    (1.0 - (ri.embedding <=> query_embedding))::real AS similarity,
    ST_Distance(
      r.location,
      ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography
    )::real AS distance_m
  FROM public.report_images ri
  INNER JOIN public.reports r ON r.id = ri.report_id
  WHERE ri.embedding IS NOT NULL
    AND r.created_at >= now() - make_interval(hours => window_hours)
    AND ST_DWithin(
      r.location,
      ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography,
      radius_meters
    )
    AND (1.0 - (ri.embedding <=> query_embedding)) >= similarity_threshold
  ORDER BY similarity DESC, distance_m ASC
  LIMIT 10;
$$;

REVOKE ALL ON FUNCTION public.find_duplicate_candidates(vector(512), double precision, double precision, double precision, double precision, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_duplicate_candidates(vector(512), double precision, double precision, double precision, double precision, integer) TO service_role;

-- ============================================================================
-- Migration: 0005_create_report_rpc.sql
-- ============================================================================
-- PawRescue Atomic Report Creation RPC
-- Inserts into reports, status_history ('Pending'), and optional report_images in a single transaction.

CREATE OR REPLACE FUNCTION public.create_report_atomic(
  p_reporter_id uuid,
  p_description text,
  p_condition text,
  p_lat double precision,
  p_lng double precision,
  p_address_label text,
  p_species text,
  p_severity real,
  p_ai_confidence real,
  p_is_ai_suggestion boolean,
  p_storage_path text DEFAULT NULL,
  p_embedding vector(512) DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_report public.reports%ROWTYPE;
BEGIN
  INSERT INTO public.reports (
    reporter_id,
    description,
    condition,
    location,
    address_label,
    species,
    severity,
    ai_confidence,
    is_ai_suggestion,
    status
  )
  VALUES (
    p_reporter_id,
    p_description,
    p_condition,
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    p_address_label,
    p_species,
    p_severity,
    p_ai_confidence,
    COALESCE(p_is_ai_suggestion, true),
    'Pending'
  )
  RETURNING * INTO v_report;

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    v_report.id,
    NULL,
    'Pending',
    p_reporter_id,
    'Report submitted'
  );

  IF p_storage_path IS NOT NULL AND length(btrim(p_storage_path)) > 0 THEN
    INSERT INTO public.report_images (
      report_id,
      storage_path,
      embedding
    )
    VALUES (
      v_report.id,
      p_storage_path,
      p_embedding
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_report.id,
    'reporter_id', v_report.reporter_id,
    'description', v_report.description,
    'species', v_report.species,
    'condition', v_report.condition,
    'severity', v_report.severity,
    'ai_confidence', v_report.ai_confidence,
    'is_ai_suggestion', v_report.is_ai_suggestion,
    'coarse_location', jsonb_build_object(
      'lat', ST_Y(v_report.coarse_location::geometry),
      'lng', ST_X(v_report.coarse_location::geometry)
    ),
    'address_label', v_report.address_label,
    'status', v_report.status,
    'created_at', v_report.created_at,
    'updated_at', v_report.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512)
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512)
) TO service_role;

-- ============================================================================
-- Migration: 0006_nearby_and_dispatch_rpcs.sql
-- ============================================================================
DROP FUNCTION IF EXISTS public.get_nearby_reports(double precision, double precision, double precision);

-- PawRescue Nearby Ranked Reports & Atomic Dispatch Acceptance RPCs
-- 1. get_nearby_reports: PostGIS ST_DWithin search with priority_config S_ij scoring.
-- 2. accept_report_atomic: Row-locked atomic transition Pending -> Accepted with assignment & history.

CREATE OR REPLACE FUNCTION public.get_nearby_reports(
  query_lat double precision,
  query_lng double precision,
  radius_km double precision DEFAULT 10.0
)
RETURNS TABLE (
  id uuid,
  description text,
  species text,
  condition text,
  severity real,
  ai_confidence real,
  is_ai_suggestion boolean,
  status text,
  address_label text,
  created_at timestamptz,
  exact_lat double precision,
  exact_lng double precision,
  coarse_lat double precision,
  coarse_lng double precision,
  distance_km double precision,
  waiting_hours double precision,
  priority_score double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH cfg AS (
    SELECT
      COALESCE((SELECT pc.alpha::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.50) AS alpha,
      COALESCE((SELECT pc.beta::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.30) AS beta,
      COALESCE((SELECT pc.gamma::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.20) AS gamma,
      COALESCE((SELECT pc.tau_km::double precision FROM public.priority_config pc WHERE pc.id = 1), 5.0) AS tau_km
  ),
  base AS (
    SELECT
      r.id,
      r.description,
      r.species,
      r.condition,
      r.severity,
      r.ai_confidence,
      r.is_ai_suggestion,
      r.status,
      r.address_label,
      r.created_at,
      ST_Y(r.location::geometry)::double precision AS exact_lat,
      ST_X(r.location::geometry)::double precision AS exact_lng,
      ST_Y(r.coarse_location::geometry)::double precision AS coarse_lat,
      ST_X(r.coarse_location::geometry)::double precision AS coarse_lng,
      (
        ST_Distance(
          r.location,
          ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography
        ) / 1000.0
      )::double precision AS distance_km,
      (
        EXTRACT(EPOCH FROM (now() - r.created_at)) / 3600.0
      )::double precision AS waiting_hours
    FROM public.reports r
    WHERE r.status IN ('Pending', 'Accepted', 'In Progress')
      AND ST_DWithin(
        r.location,
        ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography,
        radius_km * 1000.0
      )
  )
  SELECT
    b.id,
    b.description,
    b.species,
    b.condition,
    b.severity,
    b.ai_confidence,
    b.is_ai_suggestion,
    b.status,
    b.address_label,
    b.created_at,
    b.exact_lat,
    b.exact_lng,
    b.coarse_lat,
    b.coarse_lng,
    b.distance_km,
    b.waiting_hours,
    (
      cfg.alpha * COALESCE(b.severity::double precision, 0.5)
      + cfg.beta * ln(1.0 + GREATEST(0.0, b.waiting_hours))
      + cfg.gamma * exp(-b.distance_km / GREATEST(cfg.tau_km, 0.000001))
    )::double precision AS priority_score
  FROM base b
  CROSS JOIN cfg
  ORDER BY priority_score DESC, b.created_at ASC;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_reports(double precision, double precision, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_reports(double precision, double precision, double precision) TO service_role;

CREATE OR REPLACE FUNCTION public.accept_report_atomic(
  p_report_id uuid,
  p_volunteer_id uuid
)
RETURNS TABLE (
  id uuid,
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT r.status
  INTO v_status
  FROM public.reports AS r
  WHERE r.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF v_status <> 'Pending' THEN
    RAISE EXCEPTION 'REPORT_ALREADY_CLAIMED';
  END IF;

  INSERT INTO public.rescue_assignments (
    report_id,
    volunteer_id
  )
  VALUES (
    p_report_id,
    p_volunteer_id
  );

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    p_report_id,
    v_status,
    'Accepted',
    p_volunteer_id,
    'Report accepted by volunteer'
  );

  RETURN QUERY
  UPDATE public.reports AS r
  SET
    status = 'Accepted',
    updated_at = now()
  WHERE r.id = p_report_id
  RETURNING r.id, r.status;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_report_atomic(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_report_atomic(uuid, uuid) TO service_role;

-- ============================================================================
-- Migration: 0007_status_and_hitl_rpcs.sql
-- ============================================================================
-- PawRescue Status Transition, HITL Duplicate Confirmation RPCs & Realtime Publication
-- 1. update_report_status_atomic: Row-locked status update, assignment completion, history, and notification.
-- 2. confirm_duplicate_atomic: Row-locked duplicate merge/unmerge with duplicate_links upsert/update and history.
-- 3. Idempotent addition of public.reports and public.notifications to supabase_realtime.

CREATE OR REPLACE FUNCTION public.update_report_status_atomic(
  p_report_id uuid,
  p_new_status text,
  p_changed_by uuid,
  p_note text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  old_status text,
  new_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_old_status text;
  v_reporter_id uuid;
BEGIN
  IF p_new_status IS NULL OR p_new_status NOT IN ('Pending', 'Accepted', 'In Progress', 'Rescued', 'Cancelled', 'Duplicate') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT r.status, r.reporter_id
  INTO v_old_status, v_reporter_id
  FROM public.reports AS r
  WHERE r.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF v_old_status IN ('Rescued', 'Cancelled', 'Duplicate') THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION';
  END IF;

  UPDATE public.reports AS r
  SET
    status = p_new_status,
    updated_at = now()
  WHERE r.id = p_report_id;

  IF p_new_status = 'Rescued' THEN
    UPDATE public.rescue_assignments AS ra
    SET completed_at = now()
    WHERE ra.report_id = p_report_id
      AND ra.completed_at IS NULL;
  END IF;

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    p_report_id,
    v_old_status,
    p_new_status,
    p_changed_by,
    p_note
  );

  IF v_reporter_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id,
      report_id,
      message
    )
    VALUES (
      v_reporter_id,
      p_report_id,
      format('Report status updated from %s to %s', v_old_status, p_new_status)
    );
  END IF;

  RETURN QUERY
  SELECT p_report_id, v_old_status, p_new_status;
END;
$$;

REVOKE ALL ON FUNCTION public.update_report_status_atomic(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_report_status_atomic(uuid, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_duplicate_atomic(
  p_report_id uuid,
  p_duplicate_of uuid,
  p_action text,
  p_volunteer_id uuid
)
RETURNS TABLE (
  report_id uuid,
  duplicate_of uuid,
  action text,
  link_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_old_status text;
  v_link_status text;
BEGIN
  IF p_report_id = p_duplicate_of THEN
    RAISE EXCEPTION 'INVALID_DUPLICATE_TARGET';
  END IF;

  IF p_action IS NULL OR p_action NOT IN ('merge', 'unmerge') THEN
    RAISE EXCEPTION 'INVALID_DUPLICATE_ACTION';
  END IF;

  SELECT r.status
  INTO v_old_status
  FROM public.reports AS r
  WHERE r.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF p_action = 'merge' THEN
    INSERT INTO public.duplicate_links (
      report_id,
      duplicate_of,
      status,
      confirmed_by
    )
    VALUES (
      p_report_id,
      p_duplicate_of,
      'confirmed',
      p_volunteer_id
    )
    ON CONFLICT ON CONSTRAINT duplicate_links_report_id_duplicate_of_key
    DO UPDATE SET
      status = 'confirmed',
      confirmed_by = EXCLUDED.confirmed_by;

    UPDATE public.reports AS r
    SET
      status = 'Duplicate',
      updated_at = now()
    WHERE r.id = p_report_id;

    INSERT INTO public.status_history (
      report_id,
      old_status,
      new_status,
      changed_by,
      note
    )
    VALUES (
      p_report_id,
      v_old_status,
      'Duplicate',
      p_volunteer_id,
      format('Merged as duplicate of %s', p_duplicate_of)
    );

    v_link_status := 'confirmed';
  ELSE
    UPDATE public.duplicate_links AS dl
    SET
      status = 'rejected',
      confirmed_by = p_volunteer_id
    WHERE dl.report_id = p_report_id
      AND dl.duplicate_of = p_duplicate_of;

    v_link_status := 'rejected';
  END IF;

  RETURN QUERY
  SELECT p_report_id, p_duplicate_of, p_action, v_link_status;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_duplicate_atomic(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_duplicate_atomic(uuid, uuid, text, uuid) TO service_role;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.reports;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- ============================================================================
-- Migration: 0008_profile_sync_trigger.sql
-- ============================================================================
-- Automatically sync auth.users -> public.profiles and ensure reporter profile exists in create_report_atomic

-- 1. Trigger function for new auth.users signups
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role text;
  v_name text;
BEGIN
  v_role := COALESCE(NEW.raw_app_meta_data->>'role', 'public_user');
  IF v_role NOT IN ('public_user', 'volunteer', 'organization', 'admin') THEN
    v_role := 'public_user';
  END IF;

  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(NEW.email, 'Citizen'), '@', 1)
  );

  INSERT INTO public.profiles (id, role, full_name, is_verified)
  VALUES (NEW.id, v_role, v_name, false)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- 2. Backfill any existing auth.users missing a profile row
INSERT INTO public.profiles (id, role, full_name, is_verified)
SELECT
  u.id,
  CASE
    WHEN (u.raw_app_meta_data->>'role') IN ('public_user', 'volunteer', 'organization', 'admin')
      THEN u.raw_app_meta_data->>'role'
    ELSE 'public_user'
  END,
  COALESCE(
    NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(u.email, 'Citizen'), '@', 1)
  ),
  false
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- 3. Harden create_report_atomic to ensure reporter profile exists before inserting report
CREATE OR REPLACE FUNCTION public.create_report_atomic(
  p_reporter_id uuid,
  p_description text,
  p_condition text,
  p_lat double precision,
  p_lng double precision,
  p_address_label text,
  p_species text,
  p_severity real,
  p_ai_confidence real,
  p_is_ai_suggestion boolean,
  p_storage_path text DEFAULT NULL,
  p_embedding vector(512) DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_report public.reports%ROWTYPE;
BEGIN
  IF p_reporter_id IS NOT NULL THEN
    INSERT INTO public.profiles (id, role, full_name, is_verified)
    VALUES (p_reporter_id, 'public_user', 'Citizen Reporter', false)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.reports (
    reporter_id,
    description,
    condition,
    location,
    address_label,
    species,
    severity,
    ai_confidence,
    is_ai_suggestion,
    status
  )
  VALUES (
    p_reporter_id,
    p_description,
    p_condition,
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    p_address_label,
    p_species,
    p_severity,
    p_ai_confidence,
    p_is_ai_suggestion,
    'Pending'
  )
  RETURNING * INTO v_report;

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    v_report.id,
    NULL,
    'Pending',
    p_reporter_id,
    'Initial report submission'
  );

  IF p_storage_path IS NOT NULL AND length(trim(p_storage_path)) > 0 THEN
    INSERT INTO public.report_images (
      report_id,
      storage_path,
      embedding
    )
    VALUES (
      v_report.id,
      p_storage_path,
      p_embedding
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_report.id,
    'reporter_id', v_report.reporter_id,
    'description', v_report.description,
    'species', v_report.species,
    'condition', v_report.condition,
    'severity', v_report.severity,
    'ai_confidence', v_report.ai_confidence,
    'is_ai_suggestion', v_report.is_ai_suggestion,
    'address_label', v_report.address_label,
    'status', v_report.status,
    'created_at', v_report.created_at,
    'coarse_location', jsonb_build_object(
      'lat', ST_Y(v_report.coarse_location::geometry),
      'lng', ST_X(v_report.coarse_location::geometry)
    ),
    'storage_path', p_storage_path
  );
END;
$$;

-- ============================================================================
-- Migration: 0009_gemini_brief_and_dispatch.sql
-- ============================================================================
-- PawRescue Gemini Rescue Brief, Live Dispatch & Escalation Migration
-- Adds ai_rescue_brief & escalation fields to reports, duty/location fields to profiles,
-- updates create_report_atomic, public_reports_view, get_nearby_reports,
-- and adds find_duplicate_candidates_v2, escalate_unaccepted_reports, and admin_set_volunteer_verification.

-- 1. Extend public.reports
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS ai_rescue_brief jsonb,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS alert_radius_km real DEFAULT 5.0;

-- 2. Extend public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_on_duty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_lat double precision,
  ADD COLUMN IF NOT EXISTS last_lng double precision,
  ADD COLUMN IF NOT EXISTS last_location_at timestamptz,
  ADD COLUMN IF NOT EXISTS area text,
  ADD COLUMN IF NOT EXISTS proof_note text;

CREATE INDEX IF NOT EXISTS idx_profiles_verified_on_duty
  ON public.profiles (is_verified, is_on_duty)
  WHERE is_verified = true AND is_on_duty = true;

-- 3. Update public.public_reports_view (append new columns at end)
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
  created_at,
  ai_rescue_brief,
  escalated_at,
  alert_radius_km
FROM public.reports;

GRANT SELECT ON public.public_reports_view TO anon, authenticated;

-- 4. Update public.create_report_atomic (drop 12-arg signature to avoid overload ambiguity)
DROP FUNCTION IF EXISTS public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512)
);

CREATE OR REPLACE FUNCTION public.create_report_atomic(
  p_reporter_id uuid,
  p_description text,
  p_condition text,
  p_lat double precision,
  p_lng double precision,
  p_address_label text,
  p_species text,
  p_severity real,
  p_ai_confidence real,
  p_is_ai_suggestion boolean,
  p_storage_path text DEFAULT NULL,
  p_embedding vector(512) DEFAULT NULL,
  p_ai_rescue_brief jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_report public.reports%ROWTYPE;
BEGIN
  IF p_reporter_id IS NOT NULL THEN
    INSERT INTO public.profiles (id, role, full_name, is_verified)
    VALUES (p_reporter_id, 'public_user', 'Citizen Reporter', false)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.reports (
    reporter_id,
    description,
    condition,
    location,
    address_label,
    species,
    severity,
    ai_confidence,
    is_ai_suggestion,
    ai_rescue_brief,
    status
  )
  VALUES (
    p_reporter_id,
    p_description,
    p_condition,
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    p_address_label,
    p_species,
    p_severity,
    p_ai_confidence,
    COALESCE(p_is_ai_suggestion, true),
    p_ai_rescue_brief,
    'Pending'
  )
  RETURNING * INTO v_report;

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    v_report.id,
    NULL,
    'Pending',
    p_reporter_id,
    'Initial report submission'
  );

  IF p_storage_path IS NOT NULL AND length(btrim(p_storage_path)) > 0 THEN
    INSERT INTO public.report_images (
      report_id,
      storage_path,
      embedding
    )
    VALUES (
      v_report.id,
      p_storage_path,
      p_embedding
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_report.id,
    'reporter_id', v_report.reporter_id,
    'description', v_report.description,
    'species', v_report.species,
    'condition', v_report.condition,
    'severity', v_report.severity,
    'ai_confidence', v_report.ai_confidence,
    'is_ai_suggestion', v_report.is_ai_suggestion,
    'ai_rescue_brief', v_report.ai_rescue_brief,
    'escalated_at', v_report.escalated_at,
    'alert_radius_km', v_report.alert_radius_km,
    'coarse_location', jsonb_build_object(
      'lat', ST_Y(v_report.coarse_location::geometry),
      'lng', ST_X(v_report.coarse_location::geometry)
    ),
    'address_label', v_report.address_label,
    'status', v_report.status,
    'storage_path', p_storage_path,
    'created_at', v_report.created_at,
    'updated_at', v_report.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512), jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512), jsonb
) TO service_role;

-- 5. PostGIS + Species Duplicate Detection v2 (no pgvector embedding required)
CREATE OR REPLACE FUNCTION public.find_duplicate_candidates_v2(
  query_species text,
  query_lat double precision,
  query_lng double precision,
  radius_meters double precision DEFAULT 150.0,
  window_hours integer DEFAULT 6
)
RETURNS TABLE (
  report_id uuid,
  species text,
  condition text,
  status text,
  address_label text,
  created_at timestamptz,
  distance_m real
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    r.id AS report_id,
    r.species,
    r.condition,
    r.status,
    r.address_label,
    r.created_at,
    ST_Distance(
      r.location,
      ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography
    )::real AS distance_m
  FROM public.reports r
  WHERE r.status <> 'Duplicate'
    AND r.created_at >= now() - make_interval(hours => window_hours)
    AND ST_DWithin(
      r.location,
      ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography,
      radius_meters
    )
    AND (
      NULLIF(btrim(COALESCE(query_species, '')), '') IS NULL
      OR LOWER(COALESCE(r.species, '')) = LOWER(btrim(query_species))
    )
  ORDER BY distance_m ASC, r.created_at DESC
  LIMIT 10;
$$;

REVOKE ALL ON FUNCTION public.find_duplicate_candidates_v2(text, double precision, double precision, double precision, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_duplicate_candidates_v2(text, double precision, double precision, double precision, integer) TO service_role;

-- 6. Update public.get_nearby_reports (drop first because RETURNS TABLE changed)
DROP FUNCTION IF EXISTS public.get_nearby_reports(double precision, double precision, double precision);

CREATE OR REPLACE FUNCTION public.get_nearby_reports(
  query_lat double precision,
  query_lng double precision,
  radius_km double precision DEFAULT 10.0
)
RETURNS TABLE (
  id uuid,
  description text,
  species text,
  condition text,
  severity real,
  ai_confidence real,
  is_ai_suggestion boolean,
  status text,
  address_label text,
  created_at timestamptz,
  exact_lat double precision,
  exact_lng double precision,
  coarse_lat double precision,
  coarse_lng double precision,
  distance_km double precision,
  waiting_hours double precision,
  priority_score double precision,
  ai_rescue_brief jsonb,
  escalated_at timestamptz,
  alert_radius_km real,
  storage_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH cfg AS (
    SELECT
      COALESCE((SELECT pc.alpha::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.50) AS alpha,
      COALESCE((SELECT pc.beta::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.30) AS beta,
      COALESCE((SELECT pc.gamma::double precision FROM public.priority_config pc WHERE pc.id = 1), 0.20) AS gamma,
      COALESCE((SELECT pc.tau_km::double precision FROM public.priority_config pc WHERE pc.id = 1), 5.0) AS tau_km
  ),
  base AS (
    SELECT
      r.id,
      r.description,
      r.species,
      r.condition,
      r.severity,
      r.ai_confidence,
      r.is_ai_suggestion,
      r.status,
      r.address_label,
      r.created_at,
      ST_Y(r.location::geometry)::double precision AS exact_lat,
      ST_X(r.location::geometry)::double precision AS exact_lng,
      ST_Y(r.coarse_location::geometry)::double precision AS coarse_lat,
      ST_X(r.coarse_location::geometry)::double precision AS coarse_lng,
      (
        ST_Distance(
          r.location,
          ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography
        ) / 1000.0
      )::double precision AS distance_km,
      (
        EXTRACT(EPOCH FROM (now() - r.created_at)) / 3600.0
      )::double precision AS waiting_hours,
      r.ai_rescue_brief,
      r.escalated_at,
      r.alert_radius_km,
      (
        SELECT ri.storage_path
        FROM public.report_images ri
        WHERE ri.report_id = r.id
        ORDER BY ri.created_at ASC
        LIMIT 1
      ) AS storage_path
    FROM public.reports r
    WHERE r.status IN ('Pending', 'Accepted', 'In Progress')
      AND ST_DWithin(
        r.location,
        ST_SetSRID(ST_MakePoint(query_lng, query_lat), 4326)::geography,
        radius_km * 1000.0
      )
  )
  SELECT
    b.id,
    b.description,
    b.species,
    b.condition,
    b.severity,
    b.ai_confidence,
    b.is_ai_suggestion,
    b.status,
    b.address_label,
    b.created_at,
    b.exact_lat,
    b.exact_lng,
    b.coarse_lat,
    b.coarse_lng,
    b.distance_km,
    b.waiting_hours,
    (
      cfg.alpha * COALESCE(b.severity::double precision, 0.5)
      + cfg.beta * ln(1.0 + GREATEST(0.0, b.waiting_hours))
      + cfg.gamma * exp(-b.distance_km / GREATEST(cfg.tau_km, 0.000001))
    )::double precision AS priority_score,
    b.ai_rescue_brief,
    b.escalated_at,
    b.alert_radius_km,
    b.storage_path
  FROM base b
  CROSS JOIN cfg
  ORDER BY priority_score DESC, b.created_at ASC;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_reports(double precision, double precision, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_reports(double precision, double precision, double precision) TO service_role;

-- 7. Escalate unaccepted Pending reports and notify nearby verified on-duty volunteers
CREATE OR REPLACE FUNCTION public.escalate_unaccepted_reports(
  p_timeout_minutes integer DEFAULT 10,
  p_expanded_radius_km double precision DEFAULT 15.0
)
RETURNS TABLE (
  report_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN QUERY
  WITH escalated AS (
    UPDATE public.reports AS r
    SET
      escalated_at = now(),
      alert_radius_km = p_expanded_radius_km,
      updated_at = now()
    WHERE r.status = 'Pending'
      AND r.escalated_at IS NULL
      AND r.created_at <= now() - make_interval(mins => p_timeout_minutes)
    RETURNING r.id, r.location, r.species, r.condition, r.address_label
  ),
  inserted_notifications AS (
    INSERT INTO public.notifications (user_id, report_id, message)
    SELECT
      p.id,
      e.id,
      format(
        'Escalated rescue alert (%s): %s near %s',
        COALESCE(e.species, 'Animal'),
        e.condition,
        COALESCE(e.address_label, 'reported location')
      )
    FROM escalated e
    INNER JOIN public.profiles p
      ON p.is_verified = true
      AND p.is_on_duty = true
      AND p.role IN ('volunteer', 'organization', 'admin')
      AND p.last_lat IS NOT NULL
      AND p.last_lng IS NOT NULL
    WHERE ST_DWithin(
      e.location,
      ST_SetSRID(ST_MakePoint(p.last_lng, p.last_lat), 4326)::geography,
      p_expanded_radius_km * 1000.0
    )
    RETURNING notifications.id
  )
  SELECT e.id AS report_id
  FROM escalated e;
END;
$$;

REVOKE ALL ON FUNCTION public.escalate_unaccepted_reports(integer, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_unaccepted_reports(integer, double precision) TO service_role;

-- 8. Admin RPC to verify/unverify a volunteer and sync auth.users.raw_app_meta_data.role
CREATE OR REPLACE FUNCTION public.admin_set_volunteer_verification(
  p_profile_id uuid,
  p_is_verified boolean,
  p_role text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  role text,
  is_verified boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id uuid;
  v_role text;
  v_is_verified boolean;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_role IS NOT NULL AND p_role NOT IN ('public_user', 'volunteer', 'organization', 'admin') THEN
    RAISE EXCEPTION 'INVALID_ROLE';
  END IF;

  UPDATE public.profiles AS p
  SET
    is_verified = p_is_verified,
    role = COALESCE(p_role, p.role),
    updated_at = now()
  WHERE p.id = p_profile_id
  RETURNING p.id, p.role, p.is_verified
  INTO v_id, v_role, v_is_verified;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  UPDATE auth.users AS u
  SET raw_app_meta_data = COALESCE(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', v_role)
  WHERE u.id = p_profile_id;

  RETURN QUERY
  SELECT v_id, v_role, v_is_verified;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_volunteer_verification(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_volunteer_verification(uuid, boolean, text) TO service_role;

-- 9. Ensure public.reports and public.notifications are in supabase_realtime
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.reports;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- ============================================================================
-- Migration: 0010_volunteer_live_location.sql
-- ============================================================================
-- PawRescue Uber-Style Live Volunteer Location Tracking Migration
-- Adds public.volunteer_live_location (last-known position only), participant-only RLS,
-- private Realtime channel authorization on realtime.messages, status-cleanup trigger,
-- and atomic service_role RPCs (upsert_volunteer_live_location, release_report_atomic).

-- 1. public.volunteer_live_location table (single latest row per active case)
CREATE TABLE IF NOT EXISTS public.volunteer_live_location (
  case_id uuid PRIMARY KEY REFERENCES public.reports(id) ON DELETE CASCADE,
  volunteer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  heading double precision CHECK (heading IS NULL OR (heading >= 0 AND heading <= 360)),
  speed double precision CHECK (speed IS NULL OR speed >= 0),
  accuracy double precision CHECK (accuracy IS NULL OR accuracy >= 0),
  transport_mode text NOT NULL DEFAULT 'bike'
    CHECK (transport_mode IN ('walking', 'bike', 'car', 'rickshaw')),
  is_paused boolean NOT NULL DEFAULT false,
  arrived_at timestamptz NULL,
  client_ts timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_volunteer_live_location_volunteer_id
  ON public.volunteer_live_location (volunteer_id);

DROP TRIGGER IF EXISTS trg_volunteer_live_location_updated_at ON public.volunteer_live_location;
CREATE TRIGGER trg_volunteer_live_location_updated_at
  BEFORE UPDATE ON public.volunteer_live_location
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Participant access helper for live tracking
CREATE OR REPLACE FUNCTION public.can_access_case_live_location(
  p_case_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_user_id IS NOT NULL
    AND p_case_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.reports r
      WHERE r.id = p_case_id
        AND r.status IN ('Accepted', 'In Progress')
        AND (
          EXISTS (
            SELECT 1
            FROM public.profiles pr
            WHERE pr.id = p_user_id
              AND pr.role = 'admin'
          )
          OR r.reporter_id = p_user_id
          OR EXISTS (
            SELECT 1
            FROM public.rescue_assignments ra
            WHERE ra.report_id = p_case_id
              AND ra.volunteer_id = p_user_id
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_case_live_location(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_case_live_location(uuid, uuid) TO authenticated, service_role;

-- 3. RLS & privileges on public.volunteer_live_location
ALTER TABLE public.volunteer_live_location ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.volunteer_live_location TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.volunteer_live_location TO authenticated;

DROP POLICY IF EXISTS volunteer_live_location_select_participant ON public.volunteer_live_location;
CREATE POLICY volunteer_live_location_select_participant
  ON public.volunteer_live_location
  FOR SELECT
  TO authenticated
  USING (public.can_access_case_live_location(case_id, auth.uid()));

DROP POLICY IF EXISTS volunteer_live_location_insert_assigned ON public.volunteer_live_location;
CREATE POLICY volunteer_live_location_insert_assigned
  ON public.volunteer_live_location
  FOR INSERT
  TO authenticated
  WITH CHECK (
    volunteer_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.reports r
      INNER JOIN public.rescue_assignments ra
        ON ra.report_id = r.id
      WHERE r.id = case_id
        AND r.status IN ('Accepted', 'In Progress')
        AND ra.volunteer_id = auth.uid()
        AND ra.completed_at IS NULL
    )
  );

DROP POLICY IF EXISTS volunteer_live_location_update_assigned ON public.volunteer_live_location;
CREATE POLICY volunteer_live_location_update_assigned
  ON public.volunteer_live_location
  FOR UPDATE
  TO authenticated
  USING (
    volunteer_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.reports r
      INNER JOIN public.rescue_assignments ra
        ON ra.report_id = r.id
      WHERE r.id = case_id
        AND r.status IN ('Accepted', 'In Progress')
        AND ra.volunteer_id = auth.uid()
        AND ra.completed_at IS NULL
    )
  )
  WITH CHECK (
    volunteer_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.reports r
      INNER JOIN public.rescue_assignments ra
        ON ra.report_id = r.id
      WHERE r.id = case_id
        AND r.status IN ('Accepted', 'In Progress')
        AND ra.volunteer_id = auth.uid()
        AND ra.completed_at IS NULL
    )
  );

DROP POLICY IF EXISTS volunteer_live_location_delete_own_or_admin ON public.volunteer_live_location;
CREATE POLICY volunteer_live_location_delete_own_or_admin
  ON public.volunteer_live_location
  FOR DELETE
  TO authenticated
  USING (volunteer_id = auth.uid() OR public.is_admin());

-- 4. Auto-cleanup trigger when a report leaves active tracking statuses
CREATE OR REPLACE FUNCTION public.cleanup_volunteer_live_location_on_report_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status NOT IN ('Accepted', 'In Progress') THEN
    DELETE FROM public.volunteer_live_location
    WHERE case_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reports_cleanup_live_location ON public.reports;
CREATE TRIGGER trg_reports_cleanup_live_location
  AFTER UPDATE OF status ON public.reports
  FOR EACH ROW
  WHEN (NEW.status NOT IN ('Accepted', 'In Progress'))
  EXECUTE FUNCTION public.cleanup_volunteer_live_location_on_report_status();

-- 5. Private Realtime channel RLS on realtime.messages (case:{id})
DO $$
BEGIN
  DROP POLICY IF EXISTS case_live_messages_select ON realtime.messages;
  CREATE POLICY case_live_messages_select
    ON realtime.messages
    FOR SELECT
    TO authenticated
    USING (
      realtime.topic() LIKE 'case:%'
      AND CASE
        WHEN realtime.topic() ~* '^case:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.can_access_case_live_location(
          NULLIF(split_part(realtime.topic(), ':', 2), '')::uuid,
          auth.uid()
        )
        ELSE false
      END
    );

  DROP POLICY IF EXISTS case_live_messages_insert_volunteer ON realtime.messages;
  CREATE POLICY case_live_messages_insert_volunteer
    ON realtime.messages
    FOR INSERT
    TO authenticated
    WITH CHECK (
      realtime.topic() LIKE 'case:%'
      AND CASE
        WHEN realtime.topic() ~* '^case:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN EXISTS (
          SELECT 1
          FROM public.reports r
          INNER JOIN public.rescue_assignments ra
            ON ra.report_id = r.id
          WHERE r.id = NULLIF(split_part(realtime.topic(), ':', 2), '')::uuid
            AND r.status IN ('Accepted', 'In Progress')
            AND ra.volunteer_id = auth.uid()
            AND ra.completed_at IS NULL
        )
        ELSE false
      END
    );
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Skipping realtime.messages RLS policies: %', SQLERRM;
END $$;

-- 6a. Service-role RPC: Upsert volunteer live location (monotonic, rate-limited, assigned volunteer only)
CREATE OR REPLACE FUNCTION public.upsert_volunteer_live_location(
  p_case_id uuid,
  p_volunteer_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_heading double precision DEFAULT NULL,
  p_speed double precision DEFAULT NULL,
  p_accuracy double precision DEFAULT NULL,
  p_transport_mode text DEFAULT 'bike',
  p_is_paused boolean DEFAULT false,
  p_arrived boolean DEFAULT false,
  p_client_ts timestamptz DEFAULT now()
)
RETURNS SETOF public.volunteer_live_location
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_report_status text;
  v_existing public.volunteer_live_location%ROWTYPE;
  v_has_existing boolean := false;
  v_client_ts timestamptz;
  v_transport_mode text;
  v_is_paused boolean;
  v_arrived boolean;
  v_arrived_at timestamptz;
  v_state_changed boolean := false;
BEGIN
  IF p_case_id IS NULL THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF p_lat IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng IS NULL OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  IF p_heading IS NOT NULL AND (p_heading < 0 OR p_heading > 360) THEN
    RAISE EXCEPTION 'INVALID_HEADING';
  END IF;

  IF p_speed IS NOT NULL AND p_speed < 0 THEN
    RAISE EXCEPTION 'INVALID_SPEED';
  END IF;

  IF p_accuracy IS NOT NULL AND p_accuracy < 0 THEN
    RAISE EXCEPTION 'INVALID_ACCURACY';
  END IF;

  v_transport_mode := COALESCE(NULLIF(btrim(p_transport_mode), ''), 'bike');
  IF v_transport_mode NOT IN ('walking', 'bike', 'car', 'rickshaw') THEN
    RAISE EXCEPTION 'INVALID_TRANSPORT_MODE';
  END IF;

  v_is_paused := COALESCE(p_is_paused, false);
  v_arrived := COALESCE(p_arrived, false);
  v_client_ts := COALESCE(p_client_ts, now());

  SELECT r.status
  INTO v_report_status
  FROM public.reports AS r
  WHERE r.id = p_case_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF v_report_status NOT IN ('Accepted', 'In Progress') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  IF p_volunteer_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.rescue_assignments AS ra
    WHERE ra.report_id = p_case_id
      AND ra.volunteer_id = p_volunteer_id
      AND ra.completed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'NOT_ASSIGNED';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.volunteer_live_location AS vll
  WHERE vll.case_id = p_case_id
  FOR UPDATE;

  v_has_existing := FOUND;

  IF v_has_existing AND v_existing.volunteer_id = p_volunteer_id THEN
    IF v_client_ts < v_existing.client_ts THEN
      RAISE EXCEPTION 'STALE_TIMESTAMP';
    END IF;

    v_state_changed :=
      (v_is_paused IS DISTINCT FROM v_existing.is_paused)
      OR (v_arrived AND v_existing.arrived_at IS NULL);

    IF NOT v_state_changed AND (now() - v_existing.updated_at) < interval '2 seconds' THEN
      RAISE EXCEPTION 'RATE_LIMITED';
    END IF;

    v_arrived_at := COALESCE(
      v_existing.arrived_at,
      CASE WHEN v_arrived THEN now() ELSE NULL END
    );
  ELSE
    v_arrived_at := CASE WHEN v_arrived THEN now() ELSE NULL END;
  END IF;

  RETURN QUERY
  INSERT INTO public.volunteer_live_location (
    case_id,
    volunteer_id,
    lat,
    lng,
    heading,
    speed,
    accuracy,
    transport_mode,
    is_paused,
    arrived_at,
    client_ts,
    updated_at
  )
  VALUES (
    p_case_id,
    p_volunteer_id,
    p_lat,
    p_lng,
    p_heading,
    p_speed,
    p_accuracy,
    v_transport_mode,
    v_is_paused,
    v_arrived_at,
    v_client_ts,
    now()
  )
  ON CONFLICT (case_id) DO UPDATE SET
    volunteer_id = EXCLUDED.volunteer_id,
    lat = EXCLUDED.lat,
    lng = EXCLUDED.lng,
    heading = EXCLUDED.heading,
    speed = EXCLUDED.speed,
    accuracy = EXCLUDED.accuracy,
    transport_mode = EXCLUDED.transport_mode,
    is_paused = EXCLUDED.is_paused,
    arrived_at = CASE
      WHEN volunteer_live_location.volunteer_id = EXCLUDED.volunteer_id
      THEN COALESCE(volunteer_live_location.arrived_at, EXCLUDED.arrived_at)
      ELSE EXCLUDED.arrived_at
    END,
    client_ts = EXCLUDED.client_ts,
    updated_at = now()
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_volunteer_live_location(
  uuid, uuid, double precision, double precision, double precision, double precision, double precision, text, boolean, boolean, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_volunteer_live_location(
  uuid, uuid, double precision, double precision, double precision, double precision, double precision, text, boolean, boolean, timestamptz
) TO service_role;

-- 6b. Service-role RPC: Atomically release an accepted/in-progress report back to Pending
CREATE OR REPLACE FUNCTION public.release_report_atomic(
  p_report_id uuid,
  p_volunteer_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_status text;
BEGIN
  IF p_report_id IS NULL THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  SELECT r.status
  INTO v_old_status
  FROM public.reports AS r
  WHERE r.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND';
  END IF;

  IF v_old_status NOT IN ('Accepted', 'In Progress') THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION';
  END IF;

  IF p_volunteer_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.rescue_assignments AS ra
    WHERE ra.report_id = p_report_id
      AND ra.volunteer_id = p_volunteer_id
      AND ra.completed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'NOT_ASSIGNED';
  END IF;

  UPDATE public.reports AS r
  SET
    status = 'Pending',
    updated_at = now()
  WHERE r.id = p_report_id;

  DELETE FROM public.rescue_assignments AS ra
  WHERE ra.report_id = p_report_id;

  DELETE FROM public.volunteer_live_location AS vll
  WHERE vll.case_id = p_report_id;

  INSERT INTO public.status_history (
    report_id,
    old_status,
    new_status,
    changed_by,
    note
  )
  VALUES (
    p_report_id,
    v_old_status,
    'Pending',
    p_volunteer_id,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Volunteer released case')
  );

  RETURN QUERY
  SELECT p_report_id, 'Pending'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.release_report_atomic(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_report_atomic(uuid, uuid, text) TO service_role;

-- 7. Add public.volunteer_live_location to supabase_realtime publication idempotently
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.volunteer_live_location;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

