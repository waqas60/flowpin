# FlowPin — Production Deployment & Operations Guide

## 1. Required Secrets & Key Generation

Never commit `.env` or `keys/*.pem`.

Generate a 256-bit AES-GCM encryption key for storing per-user GitHub and Flagsmith credentials at rest:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set the output as `FLOWPIN_ENCRYPTION_KEY`. To rotate keys without invalidating existing connections, set the new key in `FLOWPIN_ENCRYPTION_KEY` and keep the old key in `FLOWPIN_ENCRYPTION_KEY_PREVIOUS` until users reconnect or re-encrypt.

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
- Set `CORS_ORIGIN` and `FRONTEND_URL` to your exact frontend HTTPS origin (e.g. `https://app.flowpin.example.com`).

## 5. GitHub OAuth & Webhook Configuration

1. In your GitHub App or GitHub OAuth App settings:
   - **Callback URL**: `https://api.flowpin.example.com/api/integrations/github/callback`
   - **Webhook URL**: `https://api.flowpin.example.com/api/webhooks/github`
   - **Webhook Secret**: Must match `GITHUB_WEBHOOK_SECRET` in `.env` verbatim.
   - **Permissions / Scopes**: `repo`, `read:user` (or Contents: Read, Metadata: Read).
2. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_OAUTH_CALLBACK_URL`.

## 6. Health & Readiness Checks

- `GET /health` — Liveness + PostgreSQL connection check (`200` / `503`).
- `GET /ready` — Readiness check verifying both PostgreSQL connectivity and valid `FLOWPIN_ENCRYPTION_KEY` configuration (`200` / `503`).
