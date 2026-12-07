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
) FROM PUBLIC;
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

REVOKE ALL ON FUNCTION public.find_duplicate_candidates_v2(text, double precision, double precision, double precision, integer) FROM PUBLIC;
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
SET search_path = public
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
