
REVOKE ALL ON FUNCTION public.generate_levelup_email(TEXT) FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS user_blocks_select ON public.user_blocks;
CREATE POLICY user_blocks_select ON public.user_blocks FOR SELECT TO authenticated
  USING (blocker_id = auth.uid() OR blocked_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.dm_is_blocked(_user_id uuid, _thread_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dm_threads t
    JOIN public.user_blocks b
      ON (b.blocker_id = t.user_a AND b.blocked_id = t.user_b)
      OR (b.blocker_id = t.user_b AND b.blocked_id = t.user_a)
    WHERE t.id = _thread_id AND _user_id IN (t.user_a, t.user_b)
  );
$$;
