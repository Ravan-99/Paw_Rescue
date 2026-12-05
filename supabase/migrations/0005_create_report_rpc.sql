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
SET search_path = public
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
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_report_atomic(
  uuid, text, text, double precision, double precision, text, text, real, real, boolean, text, vector(512)
) TO service_role;
