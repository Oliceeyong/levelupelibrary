
-- ============ PROFILES ============
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  gender TEXT CHECK (gender IN ('male','female','prefer_not_to_say')),
  phone TEXT,
  institution TEXT,
  department TEXT,
  occupation TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_profiles_gender ON public.profiles(gender);
CREATE INDEX idx_profiles_status ON public.profiles(status);
CREATE INDEX idx_profiles_created_at ON public.profiles(created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ============ HELPERS ============
CREATE OR REPLACE FUNCTION public.is_admin(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id = _user_id AND p.role = 'admin' AND p.status = 'active');
$$;

CREATE OR REPLACE FUNCTION public.is_active(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id = _user_id AND p.status = 'active');
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- role/status can never be changed by the owner, only by an admin (or trusted server role)
CREATE OR REPLACE FUNCTION public.protect_profile_privileges()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- trusted server-side context
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status)
     AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to modify role or status';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_profiles_protect BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileges();

-- automatic profile creation; metadata can never set role/status
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g TEXT;
BEGIN
  g := NULLIF(NEW.raw_user_meta_data ->> 'gender', '');
  IF g IS NOT NULL AND g NOT IN ('male','female','prefer_not_to_say') THEN g := NULL; END IF;
  INSERT INTO public.profiles (id, full_name, email, gender, phone, institution, department, occupation, role, status)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name',''), split_part(NEW.email,'@',1)),
    NEW.email,
    g,
    NULLIF(NEW.raw_user_meta_data ->> 'phone',''),
    NULLIF(NEW.raw_user_meta_data ->> 'institution',''),
    NULLIF(NEW.raw_user_meta_data ->> 'department',''),
    NULLIF(NEW.raw_user_meta_data ->> 'occupation',''),
    'user', 'active'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $$;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "profiles_insert_self" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());
CREATE POLICY "profiles_delete_admin" ON public.profiles FOR DELETE TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============ CATEGORIES ============
CREATE TABLE public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT ALL ON public.categories TO service_role;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "categories_read" ON public.categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "categories_admin" ON public.categories FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ RESOURCES ============
CREATE TABLE public.resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  author TEXT,
  description TEXT,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('pdf','word','image','video')),
  file_path TEXT NOT NULL,
  cover_path TEXT,
  file_size BIGINT,
  mime_type TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_resources_title ON public.resources(title);
CREATE INDEX idx_resources_author ON public.resources(author);
CREATE INDEX idx_resources_category ON public.resources(category_id);
CREATE INDEX idx_resources_type ON public.resources(resource_type);
CREATE INDEX idx_resources_created_at ON public.resources(created_at);
CREATE INDEX idx_resources_published ON public.resources(is_published);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.resources TO authenticated;
GRANT ALL ON public.resources TO service_role;
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER trg_resources_updated_at BEFORE UPDATE ON public.resources
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE POLICY "resources_read_published" ON public.resources FOR SELECT TO authenticated
  USING ((is_published AND public.is_active(auth.uid())) OR public.is_admin(auth.uid()));
CREATE POLICY "resources_admin" ON public.resources FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ GROUPS ============
CREATE TABLE public.groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.groups TO authenticated;
GRANT ALL ON public.groups TO service_role;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);
CREATE INDEX idx_group_members_user ON public.group_members(user_id);
CREATE INDEX idx_group_members_group ON public.group_members(group_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_members TO authenticated;
GRANT ALL ON public.group_members TO service_role;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_group_member(_user_id UUID, _group_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.group_members gm
    WHERE gm.user_id = _user_id AND gm.group_id = _group_id);
$$;

CREATE POLICY "groups_read_member" ON public.groups FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()) OR public.is_group_member(auth.uid(), id));
CREATE POLICY "groups_admin" ON public.groups FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "group_members_read_own" ON public.group_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "group_members_admin" ON public.group_members FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ DOWNLOAD PERMISSIONS ============
CREATE TABLE public.download_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  permission_type TEXT NOT NULL CHECK (permission_type IN ('individual','group','all_users')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  CONSTRAINT download_permissions_shape CHECK (
    (permission_type = 'individual' AND user_id IS NOT NULL AND group_id IS NULL) OR
    (permission_type = 'group' AND group_id IS NOT NULL AND user_id IS NULL) OR
    (permission_type = 'all_users' AND user_id IS NULL AND group_id IS NULL)
  )
);
CREATE INDEX idx_dp_resource ON public.download_permissions(resource_id);
CREATE INDEX idx_dp_user ON public.download_permissions(user_id);
CREATE INDEX idx_dp_group ON public.download_permissions(group_id);
CREATE UNIQUE INDEX idx_dp_unique_individual ON public.download_permissions(resource_id, user_id) WHERE permission_type = 'individual';
CREATE UNIQUE INDEX idx_dp_unique_group ON public.download_permissions(resource_id, group_id) WHERE permission_type = 'group';
CREATE UNIQUE INDEX idx_dp_unique_all ON public.download_permissions(resource_id) WHERE permission_type = 'all_users';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.download_permissions TO authenticated;
GRANT ALL ON public.download_permissions TO service_role;
ALTER TABLE public.download_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dp_read_relevant" ON public.download_permissions FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()) OR user_id = auth.uid()
    OR (group_id IS NOT NULL AND public.is_group_member(auth.uid(), group_id))
    OR permission_type = 'all_users');
CREATE POLICY "dp_admin" ON public.download_permissions FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ DOWNLOAD REQUESTS ============
CREATE TABLE public.download_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_note TEXT
);
CREATE UNIQUE INDEX idx_dr_unique_pending ON public.download_requests(resource_id, user_id) WHERE status = 'pending';
CREATE INDEX idx_dr_status ON public.download_requests(status);
CREATE INDEX idx_dr_user ON public.download_requests(user_id);
CREATE INDEX idx_dr_resource ON public.download_requests(resource_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.download_requests TO authenticated;
GRANT ALL ON public.download_requests TO service_role;
ALTER TABLE public.download_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dr_read" ON public.download_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "dr_insert_own" ON public.download_requests FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'pending' AND public.is_active(auth.uid()));
CREATE POLICY "dr_admin" ON public.download_requests FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ DOWNLOAD HISTORY ============
CREATE TABLE public.download_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  downloaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  authorization_source TEXT,
  user_agent TEXT
);
CREATE INDEX idx_dh_user ON public.download_history(user_id);
CREATE INDEX idx_dh_resource ON public.download_history(resource_id);
GRANT SELECT ON public.download_history TO authenticated;
GRANT ALL ON public.download_history TO service_role;
ALTER TABLE public.download_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dh_read" ON public.download_history FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- ============ FAVORITES ============
CREATE TABLE public.favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, resource_id)
);
CREATE INDEX idx_fav_user ON public.favorites(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.favorites TO authenticated;
GRANT ALL ON public.favorites TO service_role;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "fav_own" ON public.favorites FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));

-- ============ AI ============
CREATE TABLE public.ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Research',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_conv_user ON public.ai_conversations(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_conversations TO authenticated;
GRANT ALL ON public.ai_conversations TO service_role;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ai_conv_own" ON public.ai_conversations FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));

CREATE TABLE public.ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_msg_conv ON public.ai_messages(conversation_id);
GRANT SELECT, INSERT ON public.ai_messages TO authenticated;
GRANT ALL ON public.ai_messages TO service_role;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ai_msg_own" ON public.ai_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.ai_conversations c
    WHERE c.id = conversation_id AND c.user_id = auth.uid()));

CREATE TABLE public.ai_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  request_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, usage_date)
);
GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ai_usage_own" ON public.ai_usage FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- ============ NOTIFICATIONS ============
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notif_user ON public.notifications(user_id);
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "notif_read_own" ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "notif_update_own" ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ============ SITE SETTINGS ============
CREATE TABLE public.site_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key TEXT UNIQUE NOT NULL,
  setting_value TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "settings_read" ON public.site_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "settings_admin" ON public.site_settings FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============ AUDIT LOGS ============
CREATE TABLE public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON public.admin_audit_logs(created_at);
GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL ON public.admin_audit_logs TO service_role;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_admin_read" ON public.admin_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============ RAG CHUNKS ============
CREATE TABLE public.resource_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  embedding JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (resource_id, chunk_index)
);
CREATE INDEX idx_chunks_resource ON public.resource_chunks(resource_id);
GRANT SELECT ON public.resource_chunks TO authenticated;
GRANT ALL ON public.resource_chunks TO service_role;
ALTER TABLE public.resource_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "chunks_admin" ON public.resource_chunks FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============ ACCESS LOGIC ============
CREATE OR REPLACE FUNCTION public.can_user_download(_resource_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _user_id IS NULL OR _resource_id IS NULL THEN RETURN FALSE; END IF;
  IF NOT public.is_active(_user_id) THEN RETURN FALSE; END IF;
  IF public.is_admin(_user_id) THEN RETURN TRUE; END IF;

  IF EXISTS (
    SELECT 1 FROM public.download_permissions dp
    WHERE dp.resource_id = _resource_id
      AND (dp.expires_at IS NULL OR dp.expires_at > now())
      AND (
        (dp.permission_type = 'individual' AND dp.user_id = _user_id)
        OR (dp.permission_type = 'group' AND EXISTS (
              SELECT 1 FROM public.group_members gm
              WHERE gm.group_id = dp.group_id AND gm.user_id = _user_id))
        OR dp.permission_type = 'all_users'
      )
  ) THEN RETURN TRUE; END IF;

  IF EXISTS (
    SELECT 1 FROM public.download_requests dr
    WHERE dr.resource_id = _resource_id AND dr.user_id = _user_id AND dr.status = 'approved'
  ) THEN RETURN TRUE; END IF;

  RETURN FALSE;
END; $$;

CREATE OR REPLACE FUNCTION public.download_authorization_source(_resource_id UUID, _user_id UUID)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE src TEXT;
BEGIN
  IF public.is_admin(_user_id) THEN RETURN 'admin'; END IF;
  SELECT dp.permission_type INTO src FROM public.download_permissions dp
   WHERE dp.resource_id = _resource_id
     AND (dp.expires_at IS NULL OR dp.expires_at > now())
     AND ((dp.permission_type = 'individual' AND dp.user_id = _user_id)
       OR (dp.permission_type = 'group' AND EXISTS (SELECT 1 FROM public.group_members gm WHERE gm.group_id = dp.group_id AND gm.user_id = _user_id))
       OR dp.permission_type = 'all_users')
   ORDER BY CASE dp.permission_type WHEN 'individual' THEN 1 WHEN 'group' THEN 2 ELSE 3 END
   LIMIT 1;
  IF src IS NOT NULL THEN RETURN src; END IF;
  IF EXISTS (SELECT 1 FROM public.download_requests dr WHERE dr.resource_id = _resource_id AND dr.user_id = _user_id AND dr.status = 'approved')
    THEN RETURN 'approved_request'; END IF;
  RETURN NULL;
END; $$;
