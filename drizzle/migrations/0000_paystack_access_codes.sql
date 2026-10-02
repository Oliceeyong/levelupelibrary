CREATE TABLE public.access_codes (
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
CREATE POLICY "codes_own_read" ON public.access_codes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_access_codes_user ON public.access_codes(user_id, status);

CREATE TABLE public.payments (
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
CREATE POLICY "payments_own_read" ON public.payments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_payments_user ON public.payments(user_id, created_at DESC);

INSERT INTO public.site_settings (setting_key, setting_value) VALUES
  ('premium_price_ngn','75000'), ('one_time_price_ngn','2000')
ON CONFLICT (setting_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.download_authorization_source(_resource_id uuid, _user_id uuid)
 RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
  IF EXISTS (SELECT 1 FROM public.access_codes c WHERE c.user_id = _user_id AND c.status = 'active' AND c.kind IN ('premium','lifetime'))
    THEN RETURN 'membership'; END IF;
  IF EXISTS (SELECT 1 FROM public.download_history h WHERE h.user_id = _user_id AND h.resource_id = _resource_id AND h.authorization_source = 'one_time_code')
    THEN RETURN 'one_time_repeat'; END IF;
  IF EXISTS (SELECT 1 FROM public.access_codes c WHERE c.user_id = _user_id AND c.status = 'active' AND c.kind = 'one_time')
    THEN RETURN 'one_time_code'; END IF;
  RETURN NULL;
END; $function$;

CREATE OR REPLACE FUNCTION public.can_user_download(_resource_id uuid, _user_id uuid)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF _user_id IS NULL OR _resource_id IS NULL THEN RETURN FALSE; END IF;
  IF NOT public.is_active(_user_id) THEN RETURN FALSE; END IF;
  RETURN public.download_authorization_source(_resource_id, _user_id) IS NOT NULL;
END; $function$;

REVOKE EXECUTE ON FUNCTION public.download_authorization_source(uuid, uuid) FROM PUBLIC, anon;