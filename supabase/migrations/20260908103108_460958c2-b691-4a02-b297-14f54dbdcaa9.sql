DROP POLICY IF EXISTS contributions_admin_all ON storage.objects;
CREATE POLICY contributions_admin_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'contributions' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'contributions' AND public.is_admin(auth.uid()));