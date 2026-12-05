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
SET search_path = public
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

REVOKE ALL ON FUNCTION public.find_duplicate_candidates(vector(512), double precision, double precision, double precision, double precision, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_duplicate_candidates(vector(512), double precision, double precision, double precision, double precision, integer) TO service_role;
