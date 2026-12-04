CREATE TABLE IF NOT EXISTS public.access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('premium','lifetime','one_time')),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','revoked')),
  source text NOT NULL DEFAULT 'admin',
  used_resource_id uuid,
  used_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.access_codes TO authenticated;
GRANT ALL ON public.access_codes TO service_role;
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS codes_own_read ON public.access_codes;
CREATE POLICY codes_own_read ON public.access_codes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_access_codes_user ON public.access_codes(user_id, status);

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE,
  product text NOT NULL CHECK (product IN ('premium','one_time')),
  amount_kobo bigint NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','abandoned')),
  provider text NOT NULL DEFAULT 'paystack',
  access_code_id uuid REFERENCES public.access_codes(id),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payments_own_read ON public.payments;
CREATE POLICY payments_own_read ON public.payments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments(user_id, created_at DESC);
INSERT INTO public.site_settings(setting_key, setting_value) VALUES
  ('premium_price_ngn', NULL), ('one_time_price_ngn', '2000')
ON CONFLICT (setting_key) DO NOTHING;
UPDATE public.site_settings SET setting_value = NULL, updated_at = now()
WHERE setting_key = 'premium_price_ngn' AND setting_value = '75000';
UPDATE public.site_settings SET setting_value = 'openai/gpt-6.2-sol', updated_at = now()
WHERE setting_key = 'ai_model' AND setting_value = 'openai/gpt-5.6-luna';
INSERT INTO public.categories (name, description) VALUES
  ('Science', 'General science, mathematics, and natural sciences'),
  ('Technology', 'Technology, computing, and digital skills'),
  ('Medicine', 'Medicine, health, and clinical education'),
  ('Genetics and Biotechnology', 'Genetics, molecular biology, and biotechnology'),
  ('Education', 'Education, teaching, and academic learning resources'),
  ('Business', 'Business, management, and workplace learning'),
  ('Finance', 'Financial literacy, accounting, and investing'),
  ('Entrepreneurship', 'Entrepreneurship, startups, and innovation'),
  ('Career Development', 'Career planning, employability, and professional skills'),
  ('Research', 'Research methods, publications, and scholarly materials'),
  ('Academic Resources', 'Study guides, textbooks, and learning materials'),
  ('Personal Development', 'Personal growth, wellbeing, and life skills'),
  ('Other', 'Resources that do not fit another category')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.resources DROP CONSTRAINT IF EXISTS resources_resource_type_check;
ALTER TABLE public.resources ADD CONSTRAINT resources_resource_type_check
  CHECK (resource_type = ANY (ARRAY['pdf','word','image','video','audio','presentation','spreadsheet','text','ebook','archive','document']));
ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'::text[];
CREATE INDEX IF NOT EXISTS idx_resources_tags ON public.resources USING gin(tags);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS levelup_email text;
CREATE OR REPLACE FUNCTION public.generate_levelup_email(_base text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE slug text; candidate text; n integer := 0;
BEGIN
  slug := lower(regexp_replace(coalesce(_base, ''), '[^a-zA-Z0-9]', '', 'g'));
  IF slug = '' THEN slug := 'member'; END IF;
  slug := left(slug, 24);
  candidate := slug || '@levelup.com';
  WHILE EXISTS (SELECT 1 FROM public.profiles p WHERE p.levelup_email = candidate) LOOP
    n := n + 1;
    candidate := slug || lpad(n::text, 2, '0') || '@levelup.com';
  END LOOP;
  RETURN candidate;
END; $$;
REVOKE EXECUTE ON FUNCTION public.generate_levelup_email(text) FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_levelup_email_key ON public.profiles(levelup_email);
UPDATE public.profiles SET levelup_email = public.generate_levelup_email(coalesce(split_part(email, '@', 1), full_name)) WHERE levelup_email IS NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g text;
BEGIN
  g := NULLIF(NEW.raw_user_meta_data ->> 'gender', '');
  IF g IS NOT NULL AND g NOT IN ('male','female','prefer_not_to_say') THEN g := NULL; END IF;
  INSERT INTO public.profiles (id, full_name, email, gender, phone, institution, department, occupation, role, status, levelup_email)
  VALUES (NEW.id, COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name',''), split_part(NEW.email,'@',1)), NEW.email, g,
    NULLIF(NEW.raw_user_meta_data ->> 'phone',''), NULLIF(NEW.raw_user_meta_data ->> 'institution',''),
    NULLIF(NEW.raw_user_meta_data ->> 'department',''), NULLIF(NEW.raw_user_meta_data ->> 'occupation',''),
    'user', 'active', public.generate_levelup_email(split_part(NEW.email,'@',1)))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.chief_admins (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.chief_admins TO authenticated;
GRANT ALL ON public.chief_admins TO service_role;
ALTER TABLE public.chief_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chief_admins_self_select ON public.chief_admins;
CREATE POLICY chief_admins_self_select ON public.chief_admins FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.resource_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.resource_comments(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  is_hidden boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.resource_comments TO authenticated;
GRANT ALL ON public.resource_comments TO service_role;
ALTER TABLE public.resource_comments ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS resource_comments_resource_idx ON public.resource_comments(resource_id, created_at);
DROP POLICY IF EXISTS rc_select ON public.resource_comments;
DROP POLICY IF EXISTS rc_insert ON public.resource_comments;
DROP POLICY IF EXISTS rc_update ON public.resource_comments;
DROP POLICY IF EXISTS rc_delete ON public.resource_comments;
CREATE POLICY rc_select ON public.resource_comments FOR SELECT TO authenticated
  USING (public.is_active(auth.uid()) AND (NOT is_hidden OR user_id = auth.uid() OR public.is_admin(auth.uid())));
CREATE POLICY rc_insert ON public.resource_comments FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid() AND public.is_active(auth.uid()) AND is_hidden = false
    AND EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_id AND r.is_published)
    AND (parent_id IS NULL OR EXISTS (
      SELECT 1 FROM public.resource_comments parent
      WHERE parent.id = resource_comments.parent_id
        AND parent.resource_id = resource_comments.resource_id
        AND parent.is_hidden = false
    ))
  );
CREATE POLICY rc_update ON public.resource_comments FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY rc_delete ON public.resource_comments FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.protect_comment_hidden()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.is_hidden IS DISTINCT FROM OLD.is_hidden AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF auth.uid() IS NOT NULL AND (
    NEW.user_id IS DISTINCT FROM OLD.user_id OR
    NEW.resource_id IS DISTINCT FROM OLD.resource_id OR
    NEW.parent_id IS DISTINCT FROM OLD.parent_id
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS resource_comments_protect ON public.resource_comments;
CREATE TRIGGER resource_comments_protect BEFORE UPDATE ON public.resource_comments FOR EACH ROW EXECUTE FUNCTION public.protect_comment_hidden();

CREATE TABLE IF NOT EXISTS public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (target_type, target_id, user_id, emoji)
);
ALTER TABLE public.reactions DROP CONSTRAINT IF EXISTS reactions_target_type_check;
ALTER TABLE public.reactions ADD CONSTRAINT reactions_target_type_check
  CHECK (target_type = ANY (ARRAY['forum_post','forum_reply','community_message','resource','resource_comment']));
GRANT SELECT, INSERT, DELETE ON public.reactions TO authenticated;
GRANT ALL ON public.reactions TO service_role;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reactions_select ON public.reactions;
DROP POLICY IF EXISTS reactions_insert ON public.reactions;
DROP POLICY IF EXISTS reactions_delete ON public.reactions;
CREATE POLICY reactions_select ON public.reactions FOR SELECT TO authenticated USING (public.is_active(auth.uid()));
CREATE POLICY reactions_insert ON public.reactions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY reactions_delete ON public.reactions FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_reactions_target ON public.reactions(target_type, target_id);

CREATE TABLE IF NOT EXISTS public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.content_reports DROP CONSTRAINT IF EXISTS content_reports_target_type_check;
ALTER TABLE public.content_reports ADD CONSTRAINT content_reports_target_type_check
  CHECK (target_type = ANY (ARRAY['forum_post','forum_reply','community_message','dm_message','user','community','resource_comment']));
GRANT SELECT, INSERT, UPDATE ON public.content_reports TO authenticated;
GRANT ALL ON public.content_reports TO service_role;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS content_reports_select ON public.content_reports;
DROP POLICY IF EXISTS content_reports_insert ON public.content_reports;
DROP POLICY IF EXISTS content_reports_update ON public.content_reports;
CREATE POLICY content_reports_select ON public.content_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY content_reports_insert ON public.content_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid() AND public.is_active(auth.uid()));
CREATE POLICY content_reports_update ON public.content_reports FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_content_reports_status ON public.content_reports(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.reward_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  points_delta integer NOT NULL CHECK (points_delta <> 0),
  event text NOT NULL CHECK (event IN ('contribution_award','withdrawal_hold','withdrawal_refund','manual_adjustment')),
  reference_id uuid,
  created_by uuid REFERENCES public.profiles(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.reward_transactions TO authenticated;
GRANT ALL ON public.reward_transactions TO service_role;
ALTER TABLE public.reward_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reward_transactions_select ON public.reward_transactions;
CREATE POLICY reward_transactions_select ON public.reward_transactions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_reward_transactions_user ON public.reward_transactions(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_withdrawals_one_pending_per_user
  ON public.withdrawal_requests(user_id) WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.is_chief_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.chief_admins ca WHERE ca.user_id = _user_id);
$$;
CREATE OR REPLACE FUNCTION public.protect_profile_privileges()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_chief_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only the Chief Admin can change administrator roles';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can change account status';
  END IF;
  IF public.is_chief_admin(OLD.id) AND (NEW.role <> 'admin' OR NEW.status <> 'active') THEN
    RAISE EXCEPTION 'Chief Admin access is protected';
  END IF;
  RETURN NEW;
END; $$;
ALTER FUNCTION public.generate_levelup_email(text) SET search_path = '';
ALTER FUNCTION public.is_admin(uuid) SET search_path = '';
ALTER FUNCTION public.is_active(uuid) SET search_path = '';
ALTER FUNCTION public.set_updated_at() SET search_path = '';
ALTER FUNCTION public.handle_new_user() SET search_path = '';
ALTER FUNCTION public.is_group_member(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.can_user_download(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.download_authorization_source(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.is_chief_admin(uuid) SET search_path = '';
ALTER FUNCTION public.is_community_member(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.community_role(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.can_manage_community(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.is_dm_participant(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.dm_is_blocked(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.sync_forum_reply_count() SET search_path = '';
ALTER FUNCTION public.sync_community_member_count() SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.is_chief_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_user_download(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.download_authorization_source(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_profile_privileges() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_comment_hidden() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bootstrap_chief_admin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_forum_reply_count() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_community_member_count() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_community_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_role(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_community(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_dm_participant(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dm_is_blocked(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_user_download(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.download_authorization_source(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_chief_admin(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bootstrap_chief_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF lower(coalesce(NEW.email, '')) = 'jehoshaphatolice@gmail.com' AND NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.profiles SET role = 'admin' WHERE id = NEW.id;
    INSERT INTO public.chief_admins(user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END; $$;
ALTER FUNCTION public.bootstrap_chief_admin() SET search_path = '';
DROP TRIGGER IF EXISTS on_auth_user_confirmed_chief_admin ON auth.users;
DROP TRIGGER IF EXISTS zz_bootstrap_chief_admin ON auth.users;
CREATE TRIGGER zz_bootstrap_chief_admin AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.bootstrap_chief_admin();
UPDATE public.profiles SET role = 'admin'
WHERE lower(email) = 'jehoshaphatolice@gmail.com'
  AND id IN (SELECT id FROM auth.users WHERE email_confirmed_at IS NOT NULL);
INSERT INTO public.chief_admins(user_id)
SELECT p.id FROM public.profiles p JOIN auth.users u ON u.id = p.id
WHERE lower(p.email) = 'jehoshaphatolice@gmail.com' AND u.email_confirmed_at IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.download_authorization_source(_resource_id uuid, _user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE src text;
BEGIN
  IF public.is_admin(_user_id) THEN RETURN 'admin'; END IF;
  SELECT dp.permission_type INTO src FROM public.download_permissions dp
   WHERE dp.resource_id = _resource_id AND (dp.expires_at IS NULL OR dp.expires_at > now())
     AND ((dp.permission_type = 'individual' AND dp.user_id = _user_id)
       OR (dp.permission_type = 'group' AND EXISTS (SELECT 1 FROM public.group_members gm WHERE gm.group_id = dp.group_id AND gm.user_id = _user_id))
       OR dp.permission_type = 'all_users')
   ORDER BY CASE dp.permission_type WHEN 'individual' THEN 1 WHEN 'group' THEN 2 ELSE 3 END LIMIT 1;
  IF src IS NOT NULL THEN RETURN src; END IF;
  IF EXISTS (SELECT 1 FROM public.download_requests dr WHERE dr.resource_id = _resource_id AND dr.user_id = _user_id AND dr.status = 'approved') THEN RETURN 'approved_request'; END IF;
  IF EXISTS (SELECT 1 FROM public.access_codes c WHERE c.user_id = _user_id AND c.status = 'active' AND c.kind IN ('premium','lifetime')) THEN RETURN 'membership'; END IF;
  IF EXISTS (SELECT 1 FROM public.access_codes c WHERE c.user_id = _user_id AND c.status = 'active' AND c.kind = 'one_time') THEN RETURN 'one_time_code'; END IF;
  RETURN NULL;
END; $$;
CREATE OR REPLACE FUNCTION public.can_user_download(_resource_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _user_id IS NULL OR _resource_id IS NULL OR NOT public.is_active(_user_id) THEN RETURN FALSE; END IF;
  RETURN public.download_authorization_source(_resource_id, _user_id) IS NOT NULL;
END; $$;
REVOKE EXECUTE ON FUNCTION public.can_user_download(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.download_authorization_source(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_user_download(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.download_authorization_source(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_payment_success(_reference text, _code text)
RETURNS TABLE(result_status text, result_product text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_payment public.payments%ROWTYPE; v_code_id uuid; v_kind text;
BEGIN
  SELECT * INTO v_payment FROM public.payments WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'unknown'::text, NULL::text; RETURN; END IF;
  IF v_payment.status = 'success' AND v_payment.access_code_id IS NOT NULL THEN
    RETURN QUERY SELECT 'success'::text, v_payment.product; RETURN;
  END IF;
  IF v_payment.status NOT IN ('pending','success') THEN
    RETURN QUERY SELECT v_payment.status, v_payment.product; RETURN;
  END IF;
  v_kind := CASE WHEN v_payment.product = 'premium' THEN 'premium' ELSE 'one_time' END;
  INSERT INTO public.access_codes(code, kind, user_id, source)
    VALUES (_code, v_kind, v_payment.user_id, 'paystack') RETURNING id INTO v_code_id;
  UPDATE public.payments SET status = 'success', paid_at = coalesce(paid_at, now()), access_code_id = v_code_id WHERE id = v_payment.id;
  INSERT INTO public.notifications(user_id, title, message, type)
    VALUES (v_payment.user_id, 'Payment successful',
      CASE WHEN v_kind = 'premium' THEN 'You are now a Premium User. Your Premium Code is ' || _code || '.'
        ELSE 'Your One-Time Access Code is ' || _code || '. It allows one download.' END, 'payment');
  RETURN QUERY SELECT 'success'::text, v_payment.product;
END; $$;
REVOKE EXECUTE ON FUNCTION public.settle_payment_success(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_payment_success(text, text) TO service_role;

INSERT INTO storage.buckets(id, name, public, file_size_limit) VALUES
  ('resources','resources',false,2147483648),
  ('covers','covers',false,10485760),
  ('videos','videos',false,5368709120),
  ('community-media','community-media',false,209715200),
  ('ai-generated-images','ai-generated-images',false,209715200),
  ('ai-generated-videos','ai-generated-videos',false,5368709120),
  ('contributions','contributions',false,209715200)
ON CONFLICT (id) DO UPDATE SET file_size_limit = EXCLUDED.file_size_limit;
DROP POLICY IF EXISTS storage_admin_select ON storage.objects;
DROP POLICY IF EXISTS storage_admin_insert ON storage.objects;
DROP POLICY IF EXISTS storage_admin_update ON storage.objects;
DROP POLICY IF EXISTS storage_admin_delete ON storage.objects;
CREATE POLICY storage_admin_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));
CREATE POLICY storage_admin_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));
CREATE POLICY storage_admin_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));
CREATE POLICY storage_admin_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('resources','covers','videos') AND public.is_admin(auth.uid()));
DROP POLICY IF EXISTS community_media_admin_all ON storage.objects;
CREATE POLICY community_media_admin_all ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'community-media' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'community-media' AND public.is_admin(auth.uid()));
DROP POLICY IF EXISTS ai_media_admin_all ON storage.objects;
CREATE POLICY ai_media_admin_all ON storage.objects FOR ALL TO authenticated
  USING (bucket_id IN ('ai-generated-images','ai-generated-videos') AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id IN ('ai-generated-images','ai-generated-videos') AND public.is_admin(auth.uid()));
DROP POLICY IF EXISTS contributions_admin_all ON storage.objects;
CREATE POLICY contributions_admin_all ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'contributions' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'contributions' AND public.is_admin(auth.uid()));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'resource_comments') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.resource_comments';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.create_withdrawal_request(
  _user_id uuid, _points integer, _amount_naira numeric, _bank_name text, _account_number text, _account_name text, _minimum integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_balance integer; v_request_id uuid;
BEGIN
  IF _points IS NULL OR _points < _minimum OR _amount_naira <= 0 THEN RAISE EXCEPTION 'invalid withdrawal amount'; END IF;
  INSERT INTO public.reward_accounts(user_id) VALUES (_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT points_balance INTO v_balance FROM public.reward_accounts WHERE user_id = _user_id FOR UPDATE;
  IF v_balance < _points THEN RAISE EXCEPTION 'insufficient points'; END IF;
  IF EXISTS (SELECT 1 FROM public.withdrawal_requests WHERE user_id = _user_id AND status = 'pending') THEN RAISE EXCEPTION 'withdrawal already pending'; END IF;
  INSERT INTO public.withdrawal_requests(user_id, points, amount_naira, bank_name, account_number, account_name)
    VALUES (_user_id, _points, _amount_naira, _bank_name, _account_number, _account_name) RETURNING id INTO v_request_id;
  UPDATE public.reward_accounts SET points_balance = points_balance - _points WHERE user_id = _user_id;
  INSERT INTO public.reward_transactions(user_id, points_delta, event, reference_id)
    VALUES (_user_id, -_points, 'withdrawal_hold', v_request_id);
  RETURN v_request_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.create_withdrawal_request(uuid, integer, numeric, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_withdrawal_request(uuid, integer, numeric, text, text, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.review_withdrawal_request(
  _request_id uuid, _admin_id uuid, _action text, _note text
) RETURNS TABLE(out_user_id uuid, out_points integer, out_status text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_request public.withdrawal_requests%ROWTYPE;
BEGIN
  IF _action NOT IN ('paid','rejected') THEN RAISE EXCEPTION 'invalid decision'; END IF;
  SELECT * INTO v_request FROM public.withdrawal_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN RAISE EXCEPTION 'withdrawal is not pending'; END IF;
  UPDATE public.withdrawal_requests SET status = _action, admin_note = left(_note, 1000), reviewed_by = _admin_id, reviewed_at = now() WHERE id = _request_id;
  IF _action = 'rejected' THEN
    UPDATE public.reward_accounts SET points_balance = points_balance + v_request.points WHERE reward_accounts.user_id = v_request.user_id;
    INSERT INTO public.reward_transactions(user_id, points_delta, event, reference_id, created_by)
      VALUES (v_request.user_id, v_request.points, 'withdrawal_refund', _request_id, _admin_id);
  END IF;
  RETURN QUERY SELECT v_request.user_id, v_request.points, _action;
END; $$;
REVOKE EXECUTE ON FUNCTION public.review_withdrawal_request(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_withdrawal_request(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.review_contribution(
  _contribution_id uuid, _admin_id uuid, _approve boolean, _points integer, _note text
) RETURNS TABLE(out_user_id uuid, out_title text, out_points_awarded integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_contribution public.contributions%ROWTYPE;
BEGIN
  SELECT * INTO v_contribution FROM public.contributions WHERE id = _contribution_id FOR UPDATE;
  IF NOT FOUND OR v_contribution.status <> 'pending' THEN RAISE EXCEPTION 'contribution is not pending'; END IF;
  IF _points < 0 THEN RAISE EXCEPTION 'invalid points'; END IF;
  UPDATE public.contributions SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
    points_awarded = CASE WHEN _approve THEN _points ELSE 0 END,
    admin_note = left(_note, 1000), reviewed_by = _admin_id, reviewed_at = now()
    WHERE id = _contribution_id;
  IF _approve AND _points > 0 THEN
    INSERT INTO public.reward_accounts(user_id, points_balance, points_earned) VALUES (v_contribution.user_id, _points, _points)
      ON CONFLICT (user_id) DO UPDATE SET points_balance = public.reward_accounts.points_balance + EXCLUDED.points_balance,
      points_earned = public.reward_accounts.points_earned + EXCLUDED.points_earned;
    INSERT INTO public.reward_transactions(user_id, points_delta, event, reference_id, created_by)
      VALUES (v_contribution.user_id, _points, 'contribution_award', _contribution_id, _admin_id);
  END IF;
  RETURN QUERY SELECT v_contribution.user_id, v_contribution.title, CASE WHEN _approve THEN _points ELSE 0 END;
END; $$;
REVOKE EXECUTE ON FUNCTION public.review_contribution(uuid, uuid, boolean, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_contribution(uuid, uuid, boolean, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_payment_success(_reference text, _code text)
RETURNS TABLE(result_status text, result_product text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_payment public.payments%ROWTYPE; v_code_id uuid; v_kind text;
BEGIN
  SELECT * INTO v_payment FROM public.payments WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'unknown'::text, NULL::text; RETURN; END IF;
  IF v_payment.status = 'success' AND v_payment.access_code_id IS NOT NULL THEN
    RETURN QUERY SELECT 'success'::text, v_payment.product; RETURN;
  END IF;
  IF v_payment.status NOT IN ('pending','success') THEN
    RETURN QUERY SELECT v_payment.status, v_payment.product; RETURN;
  END IF;
  v_kind := CASE WHEN v_payment.product = 'premium' THEN 'premium' ELSE 'one_time' END;
  INSERT INTO public.access_codes(code, kind, user_id, source)
    VALUES (_code, v_kind, v_payment.user_id, 'paystack') RETURNING id INTO v_code_id;
  UPDATE public.payments SET status = 'success', paid_at = coalesce(paid_at, now()), access_code_id = v_code_id WHERE id = v_payment.id;
  INSERT INTO public.notifications(user_id, title, message, type)
    VALUES (v_payment.user_id, 'Payment successful',
      CASE WHEN v_kind = 'premium' THEN 'You are now a Premium User. Your Premium Code is ' || _code || '.'
        ELSE 'Your One-Time Access Code is ' || _code || '. It allows one download.' END, 'payment');
  RETURN QUERY SELECT 'success'::text, v_payment.product;
END; $$;
REVOKE EXECUTE ON FUNCTION public.settle_payment_success(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_payment_success(text, text) TO service_role;
