REVOKE ALL ON FUNCTION public.protect_profile_privileges() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_forum_reply_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_community_member_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.community_role(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.download_authorization_source(uuid, uuid) FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS community_media_admin_all ON storage.objects;
CREATE POLICY community_media_admin_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'community-media' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'community-media' AND public.is_admin(auth.uid()));

DROP POLICY IF EXISTS ai_media_admin_all ON storage.objects;
CREATE POLICY ai_media_admin_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id IN ('ai-generated-images', 'ai-generated-videos') AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id IN ('ai-generated-images', 'ai-generated-videos') AND public.is_admin(auth.uid()));