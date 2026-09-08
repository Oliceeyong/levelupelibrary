ALTER TABLE public.communities
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS invite_code text;

UPDATE public.communities SET invite_code = encode(gen_random_bytes(9), 'hex') WHERE invite_code IS NULL;
ALTER TABLE public.communities ALTER COLUMN invite_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS communities_invite_code_key ON public.communities (invite_code);

ALTER TABLE public.community_members
  ADD COLUMN IF NOT EXISTS cleared_at timestamptz;

ALTER TABLE public.community_messages
  ADD COLUMN IF NOT EXISTS attachment_path text,
  ADD COLUMN IF NOT EXISTS attachment_mime text,
  ADD COLUMN IF NOT EXISTS attachment_name text,
  ADD COLUMN IF NOT EXISTS attachment_kind text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id);

DROP POLICY IF EXISTS community_messages_insert ON public.community_messages;
CREATE POLICY community_messages_insert ON public.community_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active(auth.uid())
    AND public.is_community_member(auth.uid(), community_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.community_members cm
      WHERE cm.community_id = community_messages.community_id
        AND cm.user_id = auth.uid() AND cm.is_muted
    )
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.communities c
        WHERE c.id = community_messages.community_id AND c.is_locked
      )
      OR public.can_manage_community(auth.uid(), community_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.community_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'video',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_calls TO authenticated;
GRANT ALL ON public.community_calls TO service_role;
ALTER TABLE public.community_calls ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_calls_select ON public.community_calls FOR SELECT TO authenticated
  USING (public.is_community_member(auth.uid(), community_id) OR public.is_admin(auth.uid()));
CREATE POLICY community_calls_insert ON public.community_calls FOR INSERT TO authenticated
  WITH CHECK (started_by = auth.uid() AND public.is_active(auth.uid()) AND public.is_community_member(auth.uid(), community_id));
CREATE POLICY community_calls_update ON public.community_calls FOR UPDATE TO authenticated
  USING (started_by = auth.uid() OR public.can_manage_community(auth.uid(), community_id))
  WITH CHECK (started_by = auth.uid() OR public.can_manage_community(auth.uid(), community_id));

CREATE TABLE IF NOT EXISTS public.call_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES public.community_calls(id) ON DELETE CASCADE,
  from_user uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.call_signals TO authenticated;
GRANT ALL ON public.call_signals TO service_role;
ALTER TABLE public.call_signals ENABLE ROW LEVEL SECURITY;
CREATE POLICY call_signals_select ON public.call_signals FOR SELECT TO authenticated
  USING (from_user = auth.uid() OR to_user = auth.uid() OR to_user IS NULL);
CREATE POLICY call_signals_insert ON public.call_signals FOR INSERT TO authenticated
  WITH CHECK (from_user = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY call_signals_delete ON public.call_signals FOR DELETE TO authenticated
  USING (from_user = auth.uid() OR to_user = auth.uid());

CREATE INDEX IF NOT EXISTS idx_call_signals_call ON public.call_signals (call_id, created_at);
CREATE INDEX IF NOT EXISTS idx_community_calls_community ON public.community_calls (community_id, status);