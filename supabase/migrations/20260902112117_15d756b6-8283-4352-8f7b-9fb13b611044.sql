
REVOKE EXECUTE ON FUNCTION public.is_admin(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.is_active(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.can_user_download(UUID, UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.download_authorization_source(UUID, UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.protect_profile_privileges() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.can_user_download(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.download_authorization_source(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_active(UUID) TO service_role;
