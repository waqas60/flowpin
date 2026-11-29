# FlowPin — Production Deployment & Operations Guide

## 1. Required Secrets & Key Generation

Never commit `.env` or `keys/*.pem`.

Generate a 256-bit AES-GCM encryption key for storing per-user Flagsmith credentials at rest:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set the output as `FLOWPIN_ENCRYPTION_KEY`. To rotate keys without invalidating existing connections, set the new key in `FLOWPIN_ENCRYPTION_KEY` and keep the old key in `FLOWPIN_ENCRYPTION_KEY_PREVIOUS`.

## 2. Database & Prisma Migrations

```bash
npm ci
npm run prisma:generate
npm run prisma:migrate
```

## 3. Production Build & Start

```bash
npm run build
npm --prefix frontend ci
npm run frontend:build
NODE_ENV=production npm start
```

Serve `frontend/dist/` via a CDN or reverse proxy (Nginx / Caddy / Cloudflare) and proxy `/api/*`, `/health`, and `/ready` to the Node.js backend (`PORT=3000`).

## 4. Reverse Proxy, HTTPS & Cookies

- Run FlowPin behind HTTPS in production.
- Set `NODE_ENV=production` (automatically enables `trust proxy` and `Secure` HTTP-only cookies).
- Set `CORS_ORIGIN`, `FRONTEND_URL`, and `APP_BASE_URL` to your exact HTTPS origins.

## 5. GitHub OAuth App (User Sign-In) vs. GitHub App (Repository Access)

FlowPin intentionally separates user authentication from repository access:

1. **GitHub OAuth App (Authentication)**:
   - Create a GitHub OAuth App in GitHub Developer Settings.
   - Set **Authorization callback URL** to: `https://api.flowpin.example.com/api/auth/github/callback`.
   - Set `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_CALLBACK_URL`.
2. **GitHub App (Repository Access & Webhooks)**:
   - Set **Setup URL (Post-installation)** to: `https://api.flowpin.example.com/api/integrations/github/install/callback`.
   - Set **Webhook URL** to: `https://api.flowpin.example.com/api/webhooks/github` with `GITHUB_WEBHOOK_SECRET`.
   - Grant read-only **Contents** and **Metadata** permissions.
   - Set `GITHUB_APP_SLUG`, `GITHUB_APP_ID`, and `GITHUB_PRIVATE_KEY_PATH`.

## 6. Health & Readiness Checks

- `GET /health` — Liveness + PostgreSQL connection check (`200` / `503`).
- `GET /ready` — Readiness check verifying PostgreSQL connectivity and valid `FLOWPIN_ENCRYPTION_KEY` configuration (`200` / `503`).
