-- Automatically sync auth.users -> public.profiles and ensure reporter profile exists in create_report_atomic

-- 1. Trigger function for new auth.users signups
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
SET search_path = public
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
