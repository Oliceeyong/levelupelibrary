INSERT INTO public.site_settings (setting_key, setting_value) VALUES
('ai_model', 'openai/gpt-5.6-luna'),
('ai_user_daily_limit', '20'),
('ai_admin_daily_limit', '200'),
('ai_max_output_tokens', '2000')
ON CONFLICT (setting_key) DO NOTHING;