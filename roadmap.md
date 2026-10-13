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

## Latest session
- [x] Group settings, admin roles, lock chat, add/remove members, delete group
- [x] Invite link + QR code, /join/$code page
- [x] Group file/media sending, clear chat, exit group, delete for me / for everyone
- [x] Browser-to-browser group voice & video calls (STUN only; TURN needed on strict networks)
- [x] In-app viewing of published resources (download still permission-gated)
- [x] "My AI creations" gallery for generated images/videos
- [x] Contribute to LEVELUP + Rewards (points, bank withdrawal requests) — member side
- [x] Admin screens for contributions & withdrawals
- [ ] Library publishing upgrade, categories, "SHARE YOUR THOUGHTS"
- [ ] Access codes, membership tiers, payments & approval emails
- [ ] Long-form (20 min) AI video stitching

## Email (private messaging) upgrade — done
- Logo installed as favicon/apple-touch/PWA icon (public/favicon.png, apple-touch-icon.png, site.webmanifest)
- Unique permanent @levelup.com address per member (profiles.levelup_email, auto-assigned on signup, shown in profile)
- Messages renamed to Email; realtime dm_messages/dm_threads/dm_calls/notifications; unread badges, read receipts
- Attachments via private dm-attachments bucket with signed upload/download
- Block/unblock enforced in RLS (dm_is_blocked) + visible status
- One-to-one WebRTC audio/video calls (dm_calls + dm_call_signals) with ringing/answer/decline/end
- Notifications clickable -> /messages?thread=<id>
- Pending: admin account promotion (awaiting which account), TURN server for restrictive networks

## Current requests
- [x] Admin role assigned to the owner account
- [x] Paystack membership page + admin payments & access codes (webhook URL to be added in Paystack dashboard)
- [ ] Real outside email sending (blocked: owner's domain setup); receiving outside mail not supported by built-in email
- [ ] Admin screens for contributions & withdrawals, library publishing upgrade, access codes
