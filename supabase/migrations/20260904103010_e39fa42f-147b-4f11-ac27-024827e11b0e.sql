
CREATE TABLE public.ai_media_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  prompt TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','completed','failed')),
  aspect_ratio TEXT,
  quality TEXT,
  duration_seconds INTEGER,
  storage_bucket TEXT,
  storage_path TEXT,
  thumbnail_path TEXT,
  job_id UUID,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
GRANT SELECT ON public.ai_media_generations TO authenticated;
GRANT ALL ON public.ai_media_generations TO service_role;
ALTER TABLE public.ai_media_generations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their generations" ON public.ai_media_generations
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE INDEX idx_ai_media_user ON public.ai_media_generations(user_id, created_at DESC);
CREATE INDEX idx_ai_media_conversation ON public.ai_media_generations(conversation_id);

CREATE TABLE public.video_generation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  requested_duration_seconds INTEGER NOT NULL,
  actual_duration_seconds INTEGER,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  quality TEXT NOT NULL DEFAULT '720p',
  style TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','planning','generating','processing','stitching','completed','failed','cancelled')),
  provider TEXT,
  model TEXT,
  provider_job_id TEXT,
  progress INTEGER NOT NULL DEFAULT 0,
  storyboard JSONB,
  script TEXT,
  scene_count INTEGER NOT NULL DEFAULT 1,
  output_path TEXT,
  thumbnail_path TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
GRANT SELECT, UPDATE ON public.video_generation_jobs TO authenticated;
GRANT ALL ON public.video_generation_jobs TO service_role;
ALTER TABLE public.video_generation_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their video jobs" ON public.video_generation_jobs
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "Owners cancel their video jobs" ON public.video_generation_jobs
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX idx_video_jobs_user ON public.video_generation_jobs(user_id, created_at DESC);
CREATE INDEX idx_video_jobs_status ON public.video_generation_jobs(status);
CREATE TRIGGER trg_video_jobs_updated_at BEFORE UPDATE ON public.video_generation_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.video_generation_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.video_generation_jobs(id) ON DELETE CASCADE,
  scene_number INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  provider_job_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','generating','completed','failed','cancelled')),
  output_path TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (job_id, scene_number)
);
GRANT SELECT ON public.video_generation_segments TO authenticated;
GRANT ALL ON public.video_generation_segments TO service_role;
ALTER TABLE public.video_generation_segments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their video segments" ON public.video_generation_segments
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.video_generation_jobs j
            WHERE j.id = job_id AND (j.user_id = auth.uid() OR public.is_admin(auth.uid())))
  );
CREATE INDEX idx_video_segments_job ON public.video_generation_segments(job_id, scene_number);

INSERT INTO public.site_settings (setting_key, setting_value) VALUES
  ('ai_image_enabled', 'true'),
  ('ai_image_daily_limit', '10'),
  ('ai_image_max_per_request', '2'),
  ('ai_image_max_quality', 'high'),
  ('ai_image_download', 'all_users'),
  ('ai_video_enabled', 'true'),
  ('ai_video_daily_limit', '3'),
  ('ai_video_max_duration_seconds', '40'),
  ('ai_video_max_concurrent', '1'),
  ('ai_video_max_quality', '720p'),
  ('ai_video_download', 'all_users')
ON CONFLICT (setting_key) DO NOTHING;
