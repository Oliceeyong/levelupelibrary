# LEVELUP E-LIBRARY — Roadmap

Note: repo was an empty TanStack starter — no existing frontend found. Frontend is being built alongside the backend, in the professional LEVELUP style.

## Phase 1 — Backend foundation
- [ ] Enable Lovable Cloud
- [ ] Migration: profiles, categories, resources, groups, group_members
- [ ] Migration: download_permissions, download_requests, download_history, favorites
- [ ] Migration: ai_conversations, ai_messages, ai_usage, notifications, site_settings, admin_audit_logs, resource_chunks
- [ ] Triggers: handle_new_user (role/status protected), updated_at, role/status change guard
- [ ] Functions: has_role/is_admin, can_user_download
- [ ] RLS on every table + indexes + CHECK constraints
- [ ] Private storage buckets: resources, covers, videos + policies

## Phase 2 — Server endpoints
- [ ] Secure download (signed URL + history)
- [ ] Request download access / approve / reject + notifications
- [ ] Admin permission grant/revoke (individual, group, all_users)
- [ ] Admin upload/delete (MIME + size validation, UUID paths)
- [ ] Admin users/groups management
- [ ] research-chat (server-side key, rate limit, ownership, title gen)

## Phase 3 — Frontend
- [ ] Design system + layout
- [ ] Auth: register (gender required), login, forgot/reset password
- [ ] Library browse/search/detail, favorites, downloads
- [ ] AI research assistant
- [ ] Admin: users, resources, permissions, requests, dashboard stats

## Phase 4 — Verification
- [ ] Typecheck, lint, security scan, end-to-end flow checks
