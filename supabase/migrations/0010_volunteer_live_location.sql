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
