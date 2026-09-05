-- ============ FORUM ============
CREATE TABLE public.forum_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  image_path text,
  is_hidden boolean NOT NULL DEFAULT false,
  reply_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.forum_posts TO authenticated;
GRANT ALL ON public.forum_posts TO service_role;
ALTER TABLE public.forum_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "forum_posts_select" ON public.forum_posts FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()) AND (NOT is_hidden OR user_id = auth.uid() OR public.is_admin(auth.uid())));
CREATE POLICY "forum_posts_insert" ON public.forum_posts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY "forum_posts_update" ON public.forum_posts FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "forum_posts_delete" ON public.forum_posts FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_forum_posts_created ON public.forum_posts (created_at DESC);
CREATE TRIGGER trg_forum_posts_updated_at BEFORE UPDATE ON public.forum_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.forum_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.forum_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  is_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.forum_replies TO authenticated;
GRANT ALL ON public.forum_replies TO service_role;
ALTER TABLE public.forum_replies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "forum_replies_select" ON public.forum_replies FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()) AND (NOT is_hidden OR user_id = auth.uid() OR public.is_admin(auth.uid())));
CREATE POLICY "forum_replies_insert" ON public.forum_replies FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY "forum_replies_update" ON public.forum_replies FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "forum_replies_delete" ON public.forum_replies FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_forum_replies_post ON public.forum_replies (post_id, created_at);

CREATE OR REPLACE FUNCTION public.sync_forum_reply_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.forum_posts SET reply_count = reply_count + 1 WHERE id = NEW.post_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.forum_posts SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END; $$;
CREATE TRIGGER trg_forum_reply_count AFTER INSERT OR DELETE ON public.forum_replies
  FOR EACH ROW EXECUTE FUNCTION public.sync_forum_reply_count();

-- ============ REACTIONS (generic) ============
CREATE TABLE public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type text NOT NULL CHECK (target_type IN ('forum_post','forum_reply','community_message')),
  target_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (target_type, target_id, user_id, emoji)
);
GRANT SELECT, INSERT, DELETE ON public.reactions TO authenticated;
GRANT ALL ON public.reactions TO service_role;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "reactions_select" ON public.reactions FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()));
CREATE POLICY "reactions_insert" ON public.reactions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY "reactions_delete" ON public.reactions FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_reactions_target ON public.reactions (target_type, target_id);

-- ============ REPORTS ============
CREATE TABLE public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('forum_post','forum_reply','community_message','dm_message','user','community')),
  target_id uuid NOT NULL,
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.content_reports TO authenticated;
GRANT ALL ON public.content_reports TO service_role;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "content_reports_select" ON public.content_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "content_reports_insert" ON public.content_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY "content_reports_update" ON public.content_reports FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE INDEX idx_content_reports_status ON public.content_reports (status, created_at DESC);

-- ============ COMMUNITIES ============
CREATE TABLE public.communities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  image_path text,
  is_private boolean NOT NULL DEFAULT false,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_count integer NOT NULL DEFAULT 0,
  is_disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.communities TO authenticated;
GRANT ALL ON public.communities TO service_role;
ALTER TABLE public.communities ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.community_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','moderator','member')),
  is_muted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (community_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_members TO authenticated;
GRANT ALL ON public.community_members TO service_role;
ALTER TABLE public.community_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_community_members_user ON public.community_members (user_id);

CREATE OR REPLACE FUNCTION public.is_community_member(_user_id uuid, _community_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.community_members cm
    WHERE cm.user_id = _user_id AND cm.community_id = _community_id);
$$;
CREATE OR REPLACE FUNCTION public.community_role(_user_id uuid, _community_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cm.role FROM public.community_members cm
   WHERE cm.user_id = _user_id AND cm.community_id = _community_id LIMIT 1;
$$;
CREATE OR REPLACE FUNCTION public.can_manage_community(_user_id uuid, _community_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin(_user_id)
      OR public.community_role(_user_id, _community_id) IN ('owner','admin','moderator');
$$;
GRANT EXECUTE ON FUNCTION public.is_community_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.community_role(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_community(uuid, uuid) TO authenticated;

CREATE POLICY "communities_select" ON public.communities FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()) AND (NOT is_private OR public.is_community_member(auth.uid(), id) OR public.is_admin(auth.uid())));
CREATE POLICY "communities_insert" ON public.communities FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY "communities_update" ON public.communities FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR public.can_manage_community(auth.uid(), id))
  WITH CHECK (owner_id = auth.uid() OR public.can_manage_community(auth.uid(), id));
CREATE POLICY "communities_delete" ON public.communities FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "community_members_select" ON public.community_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_community_member(auth.uid(), community_id) OR public.is_admin(auth.uid()));
CREATE POLICY "community_members_insert" ON public.community_members FOR INSERT TO authenticated
  WITH CHECK (public.is_active(auth.uid()) AND (user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id)));
CREATE POLICY "community_members_update" ON public.community_members FOR UPDATE TO authenticated
  USING (public.can_manage_community(auth.uid(), community_id))
  WITH CHECK (public.can_manage_community(auth.uid(), community_id));
CREATE POLICY "community_members_delete" ON public.community_members FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id));

CREATE OR REPLACE FUNCTION public.sync_community_member_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.communities SET member_count = member_count + 1 WHERE id = NEW.community_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.communities SET member_count = GREATEST(member_count - 1, 0) WHERE id = OLD.community_id;
  END IF;
  RETURN NULL;
END; $$;
CREATE TRIGGER trg_community_member_count AFTER INSERT OR DELETE ON public.community_members
  FOR EACH ROW EXECUTE FUNCTION public.sync_community_member_count();
CREATE TRIGGER trg_communities_updated_at BEFORE UPDATE ON public.communities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.community_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  invited_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (community_id, invited_user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_invites TO authenticated;
GRANT ALL ON public.community_invites TO service_role;
ALTER TABLE public.community_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "community_invites_select" ON public.community_invites FOR SELECT TO authenticated
  USING (invited_user_id = auth.uid() OR invited_by = auth.uid() OR public.can_manage_community(auth.uid(), community_id));
CREATE POLICY "community_invites_insert" ON public.community_invites FOR INSERT TO authenticated
  WITH CHECK (invited_by = auth.uid() AND public.is_community_member(auth.uid(), community_id));
CREATE POLICY "community_invites_update" ON public.community_invites FOR UPDATE TO authenticated
  USING (invited_user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id))
  WITH CHECK (invited_user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id));
CREATE POLICY "community_invites_delete" ON public.community_invites FOR DELETE TO authenticated
  USING (invited_user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id));

CREATE TABLE public.community_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  parent_id uuid REFERENCES public.community_messages(id) ON DELETE CASCADE,
  is_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_messages TO authenticated;
GRANT ALL ON public.community_messages TO service_role;
ALTER TABLE public.community_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "community_messages_select" ON public.community_messages FOR SELECT TO authenticated
  USING (public.is_community_member(auth.uid(), community_id) OR public.is_admin(auth.uid()));
CREATE POLICY "community_messages_insert" ON public.community_messages FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid())
    AND public.is_community_member(auth.uid(), community_id)
    AND NOT EXISTS (SELECT 1 FROM public.community_members cm
      WHERE cm.community_id = community_messages.community_id AND cm.user_id = auth.uid() AND cm.is_muted));
CREATE POLICY "community_messages_update" ON public.community_messages FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id))
  WITH CHECK (user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id));
CREATE POLICY "community_messages_delete" ON public.community_messages FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.can_manage_community(auth.uid(), community_id));
CREATE INDEX idx_community_messages_room ON public.community_messages (community_id, created_at DESC);

-- ============ DIRECT MESSAGES ============
CREATE TABLE public.dm_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);
GRANT SELECT, INSERT, UPDATE ON public.dm_threads TO authenticated;
GRANT ALL ON public.dm_threads TO service_role;
ALTER TABLE public.dm_threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dm_threads_select" ON public.dm_threads FOR SELECT TO authenticated
  USING (auth.uid() IN (user_a, user_b));
CREATE POLICY "dm_threads_insert" ON public.dm_threads FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IN (user_a, user_b) AND public.is_active(auth.uid()));
CREATE POLICY "dm_threads_update" ON public.dm_threads FOR UPDATE TO authenticated
  USING (auth.uid() IN (user_a, user_b)) WITH CHECK (auth.uid() IN (user_a, user_b));

CREATE OR REPLACE FUNCTION public.is_dm_participant(_user_id uuid, _thread_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.dm_threads t
    WHERE t.id = _thread_id AND _user_id IN (t.user_a, t.user_b));
$$;
GRANT EXECUTE ON FUNCTION public.is_dm_participant(uuid, uuid) TO authenticated;

CREATE TABLE public.dm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dm_messages TO authenticated;
GRANT ALL ON public.dm_messages TO service_role;
ALTER TABLE public.dm_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dm_messages_select" ON public.dm_messages FOR SELECT TO authenticated
  USING (public.is_dm_participant(auth.uid(), thread_id));
CREATE POLICY "dm_messages_insert" ON public.dm_messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND public.is_active(auth.uid()) AND public.is_dm_participant(auth.uid(), thread_id));
CREATE POLICY "dm_messages_update" ON public.dm_messages FOR UPDATE TO authenticated
  USING (public.is_dm_participant(auth.uid(), thread_id))
  WITH CHECK (public.is_dm_participant(auth.uid(), thread_id));
CREATE POLICY "dm_messages_delete" ON public.dm_messages FOR DELETE TO authenticated
  USING (sender_id = auth.uid());
CREATE INDEX idx_dm_messages_thread ON public.dm_messages (thread_id, created_at DESC);

CREATE TABLE public.user_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (blocker_id, blocked_id)
);
GRANT SELECT, INSERT, DELETE ON public.user_blocks TO authenticated;
GRANT ALL ON public.user_blocks TO service_role;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_blocks_select" ON public.user_blocks FOR SELECT TO authenticated
  USING (blocker_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "user_blocks_insert" ON public.user_blocks FOR INSERT TO authenticated
  WITH CHECK (blocker_id = auth.uid());
CREATE POLICY "user_blocks_delete" ON public.user_blocks FOR DELETE TO authenticated
  USING (blocker_id = auth.uid());

-- ============ MODERATION ============
CREATE TABLE public.moderation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pattern text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL DEFAULT 'high' CHECK (severity IN ('low','medium','high','critical')),
  is_enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.moderation_rules TO authenticated;
GRANT ALL ON public.moderation_rules TO service_role;
ALTER TABLE public.moderation_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "moderation_rules_admin" ON public.moderation_rules FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

CREATE TABLE public.moderation_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('dm_message','community_message','forum_post','forum_reply')),
  source_id uuid,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'high' CHECK (severity IN ('low','medium','high','critical')),
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  detector text NOT NULL DEFAULT 'rules',
  excerpt text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.moderation_alerts TO authenticated;
GRANT ALL ON public.moderation_alerts TO service_role;
ALTER TABLE public.moderation_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "moderation_alerts_admin_select" ON public.moderation_alerts FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));
CREATE POLICY "moderation_alerts_admin_update" ON public.moderation_alerts FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE INDEX idx_moderation_alerts_status ON public.moderation_alerts (status, created_at DESC);

CREATE TABLE public.moderation_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id uuid REFERENCES public.moderation_alerts(id) ON DELETE SET NULL,
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.moderation_access_logs TO authenticated;
GRANT ALL ON public.moderation_access_logs TO service_role;
ALTER TABLE public.moderation_access_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "moderation_access_logs_admin_select" ON public.moderation_access_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

INSERT INTO public.moderation_rules (pattern, category, severity) VALUES
  ('kill you', 'violence', 'critical'),
  ('bomb attack', 'terrorism', 'critical'),
  ('child porn', 'child_exploitation', 'critical'),
  ('sell a kidney', 'trafficking', 'critical'),
  ('wire transfer scam', 'fraud', 'high'),
  ('ransomware', 'malware', 'high'),
  ('buy a gun illegally', 'weapons', 'critical');

INSERT INTO public.site_settings (setting_key, setting_value) VALUES
  ('moderation_enabled', 'true'),
  ('moderation_ai_enabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;