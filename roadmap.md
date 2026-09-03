# LEVELUP E-LIBRARY — roadmap

## Phase 1 — Database & security (done)
- [x] Schema: profiles, categories, resources, groups, group_members, download_permissions,
      download_requests, download_history, favorites, ai_conversations, ai_messages, ai_usage,
      notifications, site_settings, admin_audit_logs, resource_chunks (RAG-ready)
- [x] Triggers: handle_new_user (role/status protected), protect_profile_privileges, set_updated_at
- [x] Functions: is_admin, is_active, can_user_download, download_authorization_source
- [x] RLS policies, GRANTs and indexes
- [x] Private storage buckets: resources, covers, videos

## Phase 2 — Server functions (done)
- [x] guards.server.ts (requireActiveProfile, requireAdmin, uuid + upload validation, audit log)
- [x] library.functions.ts (profile, categories, resources, favorites, history, notifications)
- [x] downloads.functions.ts (short-lived signed URLs, access requests)
- [x] admin.functions.ts (users, groups, permissions, requests, uploads, dashboard stats)
- [x] ai.functions.ts (research chat, per-day rate limits, conversation history)

## Phase 3 — Frontend (done)
- [x] Design system (navy/brass tokens, Fraunces + Manrope)
- [x] Public landing, auth (email/password + Google), password reset
- [x] Member area: library, resource detail, favorites, downloads, profile, AI research
- [x] Admin area: dashboard, users & groups, resources + uploads, resource access, requests

## Phase 4 — Follow-ups
- [x] Seed library categories + site settings
- [x] In-app notification centre (bell + mark as read)
- [ ] Seed real resources (needs uploaded files)
- [ ] RAG ingestion pipeline into resource_chunks
- [ ] Email notifications for request decisions
