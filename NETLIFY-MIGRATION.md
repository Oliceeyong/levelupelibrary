# Netlify migration status

This branch is a staging branch for preparing a Netlify deployment. The original `main` branch is intentionally unchanged.

## Important: not ready for production deployment

The current `vite.config.ts` uses `@lovable.dev/vite-tanstack-config`, which configures Nitro with a Cloudflare target. Netlify's supported TanStack Start deployment uses `@netlify/vite-plugin-tanstack-start`. The Vite configuration and Bun lockfile must be migrated and build-tested on this branch before connecting or deploying the site.

The Netlify build settings are staged in `netlify.toml`:
- Build command: `bun run build`
- Publish directory: `dist/client`

## Backend and secrets

This configuration does not migrate Lovable Cloud. Do not point production traffic at this branch until the existing database, authentication, storage objects, edge functions, payment/webhook flows, email, AI/media providers, and environment secrets have been inventoried and a tested migration plan is in place.

Never commit `.env`, service-role keys, database passwords, Paystack secret keys, or AI provider keys. Configure secrets in Netlify's environment-variable settings only after the backend migration is ready.
