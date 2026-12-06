# Baharan Language Academy

Bilingual (Persian / English) academy website and Cloudflare Worker API foundation.

## Current architecture
- **GitHub Pages:** public static website.
- **Cloudflare Worker:** API, authentication and authorization boundary.
- **Cloudflare D1:** structured application data.
- **Aparat:** video hosting; only lesson metadata and player references belong in D1.
- **Payments:** intentionally disabled in this initial release.

## Repository layout
- `index.html` — public landing page.
- `assets/` — styles, scripts and favicon.
- `worker/src/index.js` — API Worker.
- `worker/migrations/` — versioned D1 schema.
- `worker/wrangler.toml` — Worker deployment configuration.

## Required Cloudflare configuration
1. The Worker name is **baharan-academy-api**. Its D1 binding must be named **DB** and point to database ID `e39bdbeb-1b77-4aa1-b1f4-14b9e6eecd76`.
2. Set Worker variable `ALLOWED_ORIGIN` to `https://zerynxcloudflare-byte.github.io`.
3. Add Worker secrets `BOOTSTRAP_SECRET` (long random one-time setup secret) and `JWT_SECRET` (long random secret). Never commit these values.
4. Apply the SQL migration in `worker/migrations/0001_initial.sql`.
5. Deploy the Worker source from `worker/` using Wrangler or the Cloudflare dashboard.

The first administrator is created through the one-time bootstrap endpoint. The bootstrap secret is required and should be removed after setup. Do not expose it in browser code or public files.

## GitHub Pages
Enable Pages for the `main` branch and repository root. The site uses relative asset paths and can be served from the repository Pages URL.

## Important status
This is the initial foundation, not a deployed or production-certified service. The Cloudflare Worker must be configured, migrated, deployed and smoke-tested before login or admin functions can work. Payment processing, full admin CRUD, course publishing, incident automation and AI operations are not enabled yet.

## Intellectual property
See [LICENSE](./LICENSE). All rights reserved, subject to applicable law and third-party licenses.
