INSERT INTO public.categories (name, description) VALUES
('Medicine & Health Sciences', 'Clinical medicine, nursing, public health and allied health resources'),
('Engineering & Technology', 'Civil, mechanical, electrical, computer and systems engineering materials'),
('Computer Science & Data', 'Programming, algorithms, data science, AI and cybersecurity'),
('Business & Economics', 'Management, finance, accounting, entrepreneurship and economics'),
('Law & Governance', 'Statutes, case law, policy and public administration'),
('Education & Pedagogy', 'Curriculum, teaching methods and educational psychology'),
('Natural Sciences', 'Physics, chemistry, biology, mathematics and earth sciences'),
('Social Sciences & Humanities', 'Sociology, psychology, history, languages and philosophy'),
('Research Methodology', 'Study design, statistics, academic writing and thesis guides'),
('Past Questions & Exam Prep', 'Past questions, revision packs and professional exam preparation')
ON CONFLICT DO NOTHING;

INSERT INTO public.site_settings (setting_key, setting_value) VALUES
('site_name', 'LEVELUP E-LIBRARY'),
('site_tagline', 'A curated digital library for scholars, researchers and professionals'),
('support_email', 'support@levelup-elibrary.org'),
('ai_assistant_enabled', 'true')
ON CONFLICT DO NOTHING;