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
GRANT SELECT, INSERT, UPDATE ON public.reports TO authenticated;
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
SET search_path = public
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
SET search_path = public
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
SET search_path = public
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
