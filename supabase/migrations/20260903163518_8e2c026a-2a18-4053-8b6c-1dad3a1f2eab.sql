-- 1) download_history: allow owner-scoped, authorized inserts only. No update/delete.
DROP POLICY IF EXISTS dh_insert_own ON public.download_history;
CREATE POLICY dh_insert_own ON public.download_history
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active(auth.uid())
    AND public.can_user_download(resource_id, auth.uid())
  );

-- 2) download_permissions: scope 'all_users' rows to active users and published resources.
DROP POLICY IF EXISTS dp_read_relevant ON public.download_permissions;
CREATE POLICY dp_read_relevant ON public.download_permissions
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR (user_id = auth.uid() AND public.is_active(auth.uid()))
    OR (group_id IS NOT NULL AND public.is_active(auth.uid()) AND public.is_group_member(auth.uid(), group_id))
    OR (
      permission_type = 'all_users'
      AND public.is_active(auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.resources r
        WHERE r.id = download_permissions.resource_id AND r.is_published
      )
    )
  );

-- 3) storage.objects: explicit admin-only direct access for the private buckets.
-- End users never touch storage directly; they receive short-lived signed URLs
-- minted server-side after authorization checks.
DROP POLICY IF EXISTS "storage_admin_select" ON storage.objects;
DROP POLICY IF EXISTS "storage_admin_insert" ON storage.objects;
DROP POLICY IF EXISTS "storage_admin_update" ON storage.objects;
DROP POLICY IF EXISTS "storage_admin_delete" ON storage.objects;

CREATE POLICY "storage_admin_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));

CREATE POLICY "storage_admin_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));

CREATE POLICY "storage_admin_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));

CREATE POLICY "storage_admin_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));