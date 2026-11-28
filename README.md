# FlowPin

## 1. What FlowPin Does

FlowPin connects **Flagsmith** feature flags and **GitHub** repositories to pin (snapshot) environment feature-flag states per workflow in **PostgreSQL**, process verified **GitHub webhooks**, scan source repositories for feature-flag usage, and compute static dependency impact across files.

---

## 2. Project Architecture

```text
flowpin/
  prisma/
    schema.prisma
    migrations/
      0001_init/migration.sql
  src/
    config/          # Zod env validation & Prisma PostgreSQL lifecycle
    controllers/     # Thin HTTP handlers
    integrations/    # External GitHub & Flagsmith API clients
    middlewares/     # Zod validation & centralized error middleware
    repositories/    # Prisma data-access layer
    routes/          # Express route definitions
    services/        # Business logic (workflows, scanner, impact, webhooks)
    types/           # Shared TypeScript interfaces
    utils/           # Errors & static code analyzer
    validators/      # Zod request schemas
    app.ts           # Express app factory
    server.ts        # Startup & graceful shutdown
  frontend/          # React + TypeScript + Vite dashboard
  tests/             # Node.js TypeScript test suites
```

---

## 3. Technology Stack

- **Backend**: Node.js, Express 5, TypeScript (strict), Zod
- **Database**: PostgreSQL + Prisma ORM (`@prisma/client`)
- **Integrations**: Octokit (`@octokit/auth-app`) for GitHub App & webhooks; Flagsmith Management API
- **Frontend**: React 19, TypeScript, Vite
- **Testing**: Node.js built-in test runner (`node --import tsx --test`)

---

## 4. Prerequisites

- **Node.js** v20 or newer
- **PostgreSQL** 14+ (local installation or managed instance)
- A **GitHub App** (for repository access & webhooks)
- A **Flagsmith** account with an Organisation Management API token

---

## 5. Installation

Install backend and frontend dependencies:

```bash
npm install
npm --prefix frontend install
```

---

## 6. Environment Variables

Copy `.env.example` to `.env` and fill in your values (never commit `.env` or `.pem` files):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | No | Backend HTTP port (default `3000`) |
| `NODE_ENV` | No | `development`, `test`, or `production` |
| `CORS_ORIGIN` | No | Allowed frontend origin (e.g. `http://localhost:5173`) |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://...`) |
| `TEST_DATABASE_URL` | Test only | Isolated PostgreSQL connection string for `npm run test:db` |
| `FLAGSMITH_API_URL` | No | Flagsmith base URL (default `https://api.flagsmith.com`) |
| `FLAGSMITH_API_TOKEN` | Yes (for Flagsmith) | Flagsmith Organisation API Key |
| `FLAGSMITH_PROJECT_ID` | Yes (for Flagsmith) | Flagsmith numeric project ID |
| `GITHUB_APP_ID` | Yes (for GitHub) | GitHub App ID |
| `GITHUB_INSTALLATION_ID` | Yes (for GitHub) | GitHub App installation ID |
| `GITHUB_PRIVATE_KEY_PATH` | Yes (for GitHub) | Path to GitHub App `.pem` private key |
| `GITHUB_WEBHOOK_SECRET` | Yes (for Webhooks) | HMAC-SHA256 webhook secret |
| `GITHUB_OWNER` | Optional | Default GitHub owner/org |
| `GITHUB_REPO` | Optional | Default GitHub repository name |

---

## 7. PostgreSQL Setup

Create a PostgreSQL database (and optionally an isolated test database):

```sql
CREATE DATABASE flowpin;
CREATE DATABASE flowpin_test;
```

Set `DATABASE_URL` in `.env`, e.g.:

```env
DATABASE_URL=postgresql://postgres:your_password@127.0.0.1:5432/flowpin?schema=public
```

---

## 8. Prisma Migration Commands

Generate Prisma Client and apply SQL migrations to your database:

```bash
npm run prisma:generate
npm run prisma:migrate
```

---

## 9. Development Commands

```bash
# Start TypeScript backend in watch mode
npm run dev

# Start Vite React dashboard (proxies /api and /health to :3000)
npm run frontend:dev
```

---

## 10. Production Build & Start Commands

```bash
# Compile backend TypeScript to dist/
npm run build

# Start compiled production backend
npm start

# Build frontend production bundle to frontend/dist/
npm run frontend:build
```

Note: The backend refuses to start if `DATABASE_URL` is missing or PostgreSQL is unreachable.

---

## 11. GitHub App Setup

1. Create a GitHub App in GitHub Developer Settings with **Repository contents (Read-only)** and **Metadata (Read-only)** permissions.
2. Generate and download a private key `.pem` file into `keys/` (gitignored).
3. Install the GitHub App on your target repository/organization and record `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID`, and `GITHUB_PRIVATE_KEY_PATH`.

---

## 12. GitHub Webhook Setup

1. In your GitHub App settings, set the Webhook URL to `https://<your-host>/api/webhooks/github`.
2. Subscribe to `push`, `installation`, and `installation_repositories` events.
3. Set the webhook secret in `GITHUB_WEBHOOK_SECRET`. FlowPin verifies `X-Hub-Signature-256` against the raw request body using `crypto.timingSafeEqual` and deduplicates deliveries via `X-GitHub-Delivery`.

---

## 13. Flagsmith Setup

1. In Flagsmith, open **Organisation -> API Access** and create an Organisation API Key (`FLAGSMITH_API_TOKEN`).
2. Copy your Project ID into `FLAGSMITH_PROJECT_ID`.
3. Requests use `Authorization: Api-Key <token>` exclusively on the backend.

---

## 14. API Endpoint Documentation

All endpoints return `{ "success": true, "data": ... }` on success and `{ "success": false, "error": { "code", "message", "details"? } }` on error (except `/health`, which returns `{ "status", "message", "database" }`).

- **Health**:
  - `GET /health` — Backend and PostgreSQL connectivity status (`200` connected, `503` degraded).
- **Flagsmith (`/api/integrations/flagsmith`)**:
  - `GET /flags` — Project, environments (excluding `api_key`), and project features.
  - `POST /flags` — Create project feature flag.
  - `GET /flags/:featureId` — Get single feature flag.
  - `PATCH /flags/:featureId` — Update global feature flag definition.
  - `GET /environments/:environmentId/flags` — Get environment feature states.
  - `PATCH /environments/:environmentId/flags/:featureId/state` — Enable/disable or update feature value in environment.
- **GitHub (`/api/integrations/github`)**:
  - `GET /installations/repositories` — List repositories accessible to the GitHub App installation.
  - `GET /repository` (optional `?owner=&repo=&branch=`) — Repository metadata and latest commit SHA.
  - `GET /branches` (optional `?owner=&repo=`) — List repository branches.
- **Webhooks (`/api/webhooks`)**:
  - `POST /github` — Verified GitHub webhook receiver with delivery deduplication.
  - `GET /github/deliveries` — List recent recorded webhook deliveries.
- **Workflows & Snapshots (`/api/workflow`)**:
  - `GET /context` — Combined Flagsmith overview + GitHub repository summary.
  - `GET /` — List workflows (optional `?status=&repo=`).
  - `GET /snapshots` — List snapshots (optional `?status=&repo=&branch=&workflowId=`).
  - `POST /snapshots` — Pin environment flags + repository/branch/commit SHA into PostgreSQL.
  - `GET /snapshots/:snapshotId` — Get snapshot by UUID.
  - `PATCH /snapshots/:snapshotId/status` — Update workflow/snapshot status (`ACTIVE`, `COMPLETED`, `FAILED`, `CANCELLED`).
  - `PATCH /snapshots/:snapshotId/complete` — Mark workflow/snapshot `COMPLETED`.
- **Source-Code Scanning & Impact (`/api/scans`)**:
  - `POST /` — Scan repository files on selected/default branch and store results + import edges.
  - `GET /` — List scans (optional `?repo=`).
  - `GET /:scanId` — Get scan details, matched/unmatched flag references, and dependency edges.
  - `GET /:scanId/impact` — Get direct flag files vs inferred reverse-dependency impacted files.

---

## 15. Testing Instructions

```bash
# TypeScript strict compile check
npm run typecheck

# Unit & API tests (mocked DB, Flagsmith, GitHub, Webhooks, Scanner/Impact)
npm test

# Real PostgreSQL restart-persistence test (requires an isolated test database)
TEST_DATABASE_URL=postgresql://postgres:password@127.0.0.1:5432/flowpin_test npm run test:db

# Frontend TypeScript & Vite build check
npm run frontend:build
```

---

## 16. Current Limitations

- **Source-code scanner**: Uses regex pattern matching for explicit Flagsmith/feature-flag calls across `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, and `.py` files (max 100 files / 200 KB per file), excluding `node_modules`, `dist`, `build`, `.git`, etc. It is not a full AST parser.
- **Dependency impact analysis**: Resolves static relative imports (`import`, `export ... from`, `require`, Python relative `from .x import y`). Path aliases (`@/`), dynamic expressions, and runtime DI are not resolved.
- **Live infrastructure verification**: Live PostgreSQL migrations/restart tests and live Flagsmith API checks require providing `DATABASE_URL` / `TEST_DATABASE_URL` and `FLAGSMITH_API_TOKEN` / `FLAGSMITH_PROJECT_ID` in `.env`.
