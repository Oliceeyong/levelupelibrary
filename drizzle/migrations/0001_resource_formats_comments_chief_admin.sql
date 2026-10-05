ALTER TABLE public.resources DROP CONSTRAINT resources_resource_type_check;
ALTER TABLE public.resources ADD CONSTRAINT resources_resource_type_check CHECK (resource_type = ANY (ARRAY['pdf','word','image','video','audio','presentation','spreadsheet','text','ebook','archive','document']));

ALTER TABLE public.reactions DROP CONSTRAINT IF EXISTS reactions_target_type_check;
ALTER TABLE public.reactions ADD CONSTRAINT reactions_target_type_check CHECK (target_type = ANY (ARRAY['forum_post','forum_reply','community_message','resource','resource_comment']));
ALTER TABLE public.content_reports DROP CONSTRAINT IF EXISTS content_reports_target_type_check;
ALTER TABLE public.content_reports ADD CONSTRAINT content_reports_target_type_check CHECK (target_type = ANY (ARRAY['forum_post','forum_reply','community_message','dm_message','user','community','resource_comment']));

-- Chief admins: who may grant/revoke admin roles
CREATE TABLE public.chief_admins (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.chief_admins TO authenticated;
GRANT ALL ON public.chief_admins TO service_role;
ALTER TABLE public.chief_admins ENABLE ROW LEVEL SECURITY;
CREATE POLICY chief_admins_self_select ON public.chief_admins FOR SELECT TO authenticated USING (user_id = auth.uid());
INSERT INTO public.chief_admins(user_id) SELECT id FROM public.profiles WHERE lower(email)='jehoshaphatolice@gmail.com' ON CONFLICT DO NOTHING;

-- Comments on published resources
CREATE TABLE public.resource_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.resource_comments(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  is_hidden boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX resource_comments_resource_idx ON public.resource_comments(resource_id, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.resource_comments TO authenticated;
GRANT ALL ON public.resource_comments TO service_role;
ALTER TABLE public.resource_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY rc_select ON public.resource_comments FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()) AND (NOT is_hidden OR user_id = auth.uid() OR public.is_admin(auth.uid())));
CREATE POLICY rc_insert ON public.resource_comments FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()) AND is_hidden = false
    AND EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_id AND r.is_published));
CREATE POLICY rc_update ON public.resource_comments FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY rc_delete ON public.resource_comments FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Only admins may change is_hidden
CREATE OR REPLACE FUNCTION public.protect_comment_hidden() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.is_hidden IS DISTINCT FROM OLD.is_hidden AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF auth.uid() IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.resource_id IS DISTINCT FROM OLD.resource_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resource_comments_protect BEFORE UPDATE ON public.resource_comments
  FOR EACH ROW EXECUTE FUNCTION public.protect_comment_hidden();
REVOKE EXECUTE ON FUNCTION public.protect_comment_hidden() FROM PUBLIC, anon, authenticated;