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
SET search_path = public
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

REVOKE ALL ON FUNCTION public.update_report_status_atomic(uuid, text, uuid, text) FROM PUBLIC;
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
SET search_path = public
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

REVOKE ALL ON FUNCTION public.confirm_duplicate_atomic(uuid, uuid, text, uuid) FROM PUBLIC;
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
