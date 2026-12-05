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
SET search_path = public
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

REVOKE ALL ON FUNCTION public.get_nearby_reports(double precision, double precision, double precision) FROM PUBLIC;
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
SET search_path = public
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

REVOKE ALL ON FUNCTION public.accept_report_atomic(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_report_atomic(uuid, uuid) TO service_role;
