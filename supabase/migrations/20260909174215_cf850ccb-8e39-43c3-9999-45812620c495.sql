
-- 1. LEVELUP addresses
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS levelup_email TEXT;

CREATE OR REPLACE FUNCTION public.generate_levelup_email(_base TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE slug TEXT; candidate TEXT; n INT := 0;
BEGIN
  slug := lower(regexp_replace(coalesce(_base,''), '[^a-zA-Z0-9]', '', 'g'));
  IF slug = '' THEN slug := 'member'; END IF;
  slug := left(slug, 24);
  candidate := slug || '@levelup.com';
  WHILE EXISTS (SELECT 1 FROM public.profiles p WHERE p.levelup_email = candidate) LOOP
    n := n + 1;
    candidate := slug || lpad(n::text, 2, '0') || '@levelup.com';
  END LOOP;
  RETURN candidate;
END; $$;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id, email, full_name FROM public.profiles WHERE levelup_email IS NULL LOOP
    UPDATE public.profiles
       SET levelup_email = public.generate_levelup_email(coalesce(split_part(r.email,'@',1), r.full_name))
     WHERE id = r.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_levelup_email_key ON public.profiles (levelup_email);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g TEXT;
BEGIN
  g := NULLIF(NEW.raw_user_meta_data ->> 'gender', '');
  IF g IS NOT NULL AND g NOT IN ('male','female','prefer_not_to_say') THEN g := NULL; END IF;
  INSERT INTO public.profiles (id, full_name, email, gender, phone, institution, department, occupation, role, status, levelup_email)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name',''), split_part(NEW.email,'@',1)),
    NEW.email,
    g,
    NULLIF(NEW.raw_user_meta_data ->> 'phone',''),
    NULLIF(NEW.raw_user_meta_data ->> 'institution',''),
    NULLIF(NEW.raw_user_meta_data ->> 'department',''),
    NULLIF(NEW.raw_user_meta_data ->> 'occupation',''),
    'user', 'active',
    public.generate_levelup_email(split_part(NEW.email,'@',1))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $$;

-- 2. DM attachments
ALTER TABLE public.dm_messages
  ADD COLUMN IF NOT EXISTS attachment_path TEXT,
  ADD COLUMN IF NOT EXISTS attachment_mime TEXT,
  ADD COLUMN IF NOT EXISTS attachment_name TEXT,
  ADD COLUMN IF NOT EXISTS attachment_kind TEXT;

-- 3. Server-side block enforcement inside RLS
CREATE OR REPLACE FUNCTION public.dm_is_blocked(_user_id uuid, _thread_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dm_threads t
    JOIN public.user_blocks b
      ON (b.blocker_id = t.user_a AND b.blocked_id = t.user_b)
      OR (b.blocker_id = t.user_b AND b.blocked_id = t.user_a)
    WHERE t.id = _thread_id AND _user_id IN (t.user_a, t.user_b)
  );
$$;

DROP POLICY IF EXISTS dm_messages_insert ON public.dm_messages;
CREATE POLICY dm_messages_insert ON public.dm_messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND public.is_active(auth.uid())
  AND public.is_dm_participant(auth.uid(), thread_id)
  AND NOT public.dm_is_blocked(auth.uid(), thread_id)
);

-- 4. One-to-one calls
CREATE TABLE IF NOT EXISTS public.dm_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  caller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'audio',
  status text NOT NULL DEFAULT 'ringing',
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON public.dm_calls TO authenticated;
GRANT ALL ON public.dm_calls TO service_role;
ALTER TABLE public.dm_calls ENABLE ROW LEVEL SECURITY;
CREATE POLICY dm_calls_select ON public.dm_calls FOR SELECT TO authenticated
  USING (public.is_dm_participant(auth.uid(), thread_id));
CREATE POLICY dm_calls_insert ON public.dm_calls FOR INSERT TO authenticated
  WITH CHECK (caller_id = auth.uid() AND public.is_dm_participant(auth.uid(), thread_id)
              AND NOT public.dm_is_blocked(auth.uid(), thread_id));
CREATE POLICY dm_calls_update ON public.dm_calls FOR UPDATE TO authenticated
  USING (public.is_dm_participant(auth.uid(), thread_id))
  WITH CHECK (public.is_dm_participant(auth.uid(), thread_id));

CREATE TABLE IF NOT EXISTS public.dm_call_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES public.dm_calls(id) ON DELETE CASCADE,
  from_user uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.dm_call_signals TO authenticated;
GRANT ALL ON public.dm_call_signals TO service_role;
ALTER TABLE public.dm_call_signals ENABLE ROW LEVEL SECURITY;
CREATE POLICY dm_call_signals_select ON public.dm_call_signals FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.dm_calls c WHERE c.id = call_id
                 AND public.is_dm_participant(auth.uid(), c.thread_id)));
CREATE POLICY dm_call_signals_insert ON public.dm_call_signals FOR INSERT TO authenticated
  WITH CHECK (from_user = auth.uid() AND EXISTS (
    SELECT 1 FROM public.dm_calls c WHERE c.id = call_id
      AND public.is_dm_participant(auth.uid(), c.thread_id)));

CREATE INDEX IF NOT EXISTS idx_dm_calls_thread ON public.dm_calls (thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dm_call_signals_call ON public.dm_call_signals (call_id, created_at);

-- 5. Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_threads;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_calls;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_call_signals;
