# FlowPin

Feature flag intelligence, source-code scanning, dependency impact analysis, and workflow snapshot pinning for GitHub repositories using Flagsmith and PostgreSQL.

---

## Problem Being Solved

As codebases grow, teams lose visibility into where feature flags are referenced, which modules depend on flagged code, which flags exist in source code without matching Flagsmith entries, and what flag values were active during a workflow or release. FlowPin connects GitHub, Flagsmith, and PostgreSQL to answer those questions from real repository data.

---

## Key Capabilities

- **GitHub App Integration**: Lists installed repositories, branches, commits, and repository source trees/files via Octokit; creates cleanup branches, commits validated edits, and opens Pull Requests (`contents: write`, `pull_requests: write`).
- **Flagsmith Management API Integration**: Reads projects, environments, and feature flags; FlowPin **never** modifies Flagsmith flags during cleanup workflows.
- **Source-Code Flag Scanner & Stale/Unused Detection**: Scans `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, and `.py` files (excluding `node_modules`, `dist`, `build`, `coverage`, `.git`, `tests/`, `test/`, `__tests__/`, `fixtures/`, `examples/`, `e2e/`, `mocks/`, `demo/`, and `*.test.*` / `*.spec.*`), strips comments while keeping line numbers exact, surfaces unresolved dynamic call warnings, and detects `unusedFlags` and `staleCandidates`.
- **Grounded AI Cleanup Proposals (Groq)**: Uses Groq (`llama-3.3-70b-versatile` by default via `GROQ_API_KEY`) to draft flag-removal edits strictly from direct/inferred files wrapped in untrusted data delimiters, verified by Zod + deterministic hallucination guard + TypeScript syntax check + optional sandboxed test execution.
- **Human-in-the-Loop PR Workflow**: Stops for explicit human confirmation (`ConfirmDialog`) before creating a branch, committing validated edits, or opening a GitHub PR. Never merges or enables auto-merge.
- **Demo Mode (`npm run demo`)**: Runs the full end-to-end flow locally (`scan -> stale/unused flags -> AI proposal -> diff review -> approve -> PR link`) with `DEMO_MODE=true` using an in-memory store, seeded `demo/seed-repo/`, and deterministic fake AI/GitHub/Flagsmith clients — zero external secrets required.
- **Dependency Impact Analysis**: Builds a static relative-import graph (`import`, `export ... from`, `require`, Python relative imports, and `@/` alias resolution) and computes reverse-dependency BFS impact separating direct files from inferred impacted files.
- **Workflows & Immutable Snapshots**: Pins Flagsmith environment flag states + GitHub commit SHAs in PostgreSQL with status transitions (`ACTIVE`, `COMPLETED`, `FAILED`, `CANCELLED`).
- **Verified GitHub Webhooks**: Validates `X-Hub-Signature-256` HMAC-SHA256 signatures against raw request bodies, deduplicates `X-GitHub-Delivery` IDs, persists deliveries, and triggers non-blocking background scans on `push` events.
- **React + Vite Dashboard**: Connects directly to all backend endpoints with loading, empty, success, and error states.

---

## Architecture Diagram

![FlowPin Architecture](docs/architecture.svg)

Editable source: [docs/architecture.excalidraw](docs/architecture.excalidraw)

---

## Technology Stack

- **Backend**: Node.js 20+, Express 5, TypeScript (strict), Zod
- **Database**: PostgreSQL + Prisma ORM (`@prisma/client`)
- **Integrations**: Octokit (`@octokit/auth-app`), Flagsmith Management API
- **Frontend**: React 19, TypeScript, Vite
- **Testing**: Node.js built-in test runner (`node --import tsx --test`)

---

## How the Application Works

1. The Express backend validates environment configuration on startup, connects to PostgreSQL via Prisma, and refuses to start if the database is unreachable.
2. Through the React dashboard or REST API, a developer selects a GitHub repository and branch, inspects Flagsmith environments/flags, and triggers source-code scans or workflow snapshots.
3. All workflows, snapshots, scans, discovered flag references, dependency edges, and webhook deliveries are persisted in PostgreSQL.

---

## Project Structure

```text
flowpin/
  docs/                  # Architecture diagram (.excalidraw + .svg) & guides
  frontend/              # React + TypeScript + Vite dashboard
  prisma/                # Prisma schema & PostgreSQL migrations
  src/
    config/              # Zod env config & Prisma lifecycle
    controllers/         # HTTP request/response handlers
    integrations/        # GitHub App & Flagsmith Management API clients
    middlewares/         # Zod validation, security headers, rate limit, errors
    repositories/        # Prisma data-access layer
    routes/              # Express route definitions
    services/            # Business logic (workflows, scanner, impact, webhooks)
    types/               # Shared TypeScript interfaces
    utils/               # Errors & static code analyzer
    validators/          # Zod schemas
    app.ts               # Express app factory
    server.ts            # Startup & graceful shutdown
  tests/                 # TypeScript unit, fixture, & PostgreSQL integration tests
```

---

## Prerequisites

- Node.js 20+
- PostgreSQL 14+ (local or managed, e.g. Neon)
- GitHub App credentials (App ID, Installation ID, `.pem` private key, Webhook secret)
- Flagsmith Organisation Management API token and Project ID

---

## Environment Configuration

Copy `.env.example` to `.env` and set your credentials (never commit `.env` or `keys/`):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | No | Backend port (default `3000`) |
| `NODE_ENV` | No | `development`, `test`, or `production` |
| `CORS_ORIGIN` | No | Allowed frontend origin (e.g. `http://localhost:5173`) |
| `DATABASE_URL` | Yes | PostgreSQL connection URI |
| `TEST_DATABASE_URL` | Test only | Isolated PostgreSQL URI for `npm run test:db` |
| `FLAGSMITH_API_URL` | No | Flagsmith base URL (default `https://api.flagsmith.com`) |
| `FLAGSMITH_API_TOKEN` | Yes (Flagsmith) | Organisation API Key (`Authorization: Api-Key ...`) |
| `FLAGSMITH_PROJECT_ID` | Yes (Flagsmith) | Numeric Flagsmith project ID |
| `GITHUB_APP_ID` | Yes (GitHub) | GitHub App ID |
| `GITHUB_INSTALLATION_ID` | Yes (GitHub) | GitHub App installation ID |
| `GITHUB_PRIVATE_KEY_PATH` | Yes (GitHub) | Path to `.pem` private key |
| `GITHUB_WEBHOOK_SECRET` | Yes (Webhooks) | HMAC-SHA256 webhook secret |
| `GITHUB_OWNER` / `GITHUB_REPO` | Optional | Default repository owner and name |
| `GROQ_API_KEY` | Yes (AI) | Groq API key for grounded cleanup proposals (not needed in `DEMO_MODE=true`) |
| `AI_MODEL` | No | Groq model ID (default `llama-3.3-70b-versatile`) |
| `AI_TIMEOUT_MS` | No | Groq request timeout (default `45000`) |
| `AI_MAX_TOKENS` | No | Maximum Groq response tokens (default `2048`) |
| `DEMO_MODE` | No | Set `true` to run with in-memory store and seeded demo clients (`npm run demo`) |
| `RUN_TARGET_TESTS` | No | Set `true` to run vendored target repo `npm test` in an isolated temp dir |

---

## Local Installation

```bash
npm install
npm --prefix frontend install
```

---

## Database Setup & Migrations

```bash
npm run prisma:generate
npm run prisma:migrate
```

---

## Running Backend & Frontend

```bash
# Development
npm run dev
npm run frontend:dev

# Production build & start
npm run build
npm start
npm run frontend:build
```

---

## Running Tests

```bash
npm run typecheck
npm test
npm run frontend:build

# Live PostgreSQL restart-persistence test (requires TEST_DATABASE_URL)
npm run test:db
```

---

## External Integration Setup

See [docs/setup-guide.md](docs/setup-guide.md) and [docs/self-testing-guide.md](docs/self-testing-guide.md) for step-by-step instructions covering PostgreSQL, GitHub App permissions, Flagsmith API keys, and local webhook tunneling.

---

## API Reference

All `/api/*` endpoints return `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message", "details"? } }`.

- `GET /health` — Server and PostgreSQL readiness (`200` connected, `503` degraded).
- `GET /api/integrations/flagsmith/flags` — Project, environments (excluding `api_key`), and features.
- `POST /api/integrations/flagsmith/flags` | `GET|PATCH /api/integrations/flagsmith/flags/:featureId` — Feature definitions.
- `GET /api/integrations/flagsmith/environments/:environmentId/flags` | `PATCH .../flags/:featureId/state` — Environment states.
- `GET /api/integrations/github/installations/repositories` | `GET /repository` | `GET /branches` — GitHub access.
- `POST /api/webhooks/github` | `GET /api/webhooks/github/deliveries` — Signed GitHub webhooks.
- `GET /api/workflow/context` | `GET /api/workflow` | `GET|POST /api/workflow/snapshots` | `GET /api/workflow/snapshots/:snapshotId` | `PATCH .../status` | `PATCH .../complete` — Workflows & snapshots.
- `GET|POST /api/scans` | `GET /api/scans/:scanId` | `GET /api/scans/:scanId/impact` — Source-code scanning & dependency impact.

---

## Current Limitations

- **Agent boundaries**: FlowPin may scan, detect stale/unused candidates, generate grounded proposals, create branches, commit only allowed files, and open draft-style review PRs. A human must approve; FlowPin never merges, enables auto-merge, or changes Flagsmith state.
- **Optional scan folder**: The "Scan folder" field limits scanning to a subdirectory prefix. In scoped scans, unused candidates are capped at medium confidence because flags used elsewhere are not counted.
- **GitHub permissions**: Opening PRs requires actual `contents: write` and `pull_requests: write`; the Live Readiness panel reads installation permissions from GitHub.
- **Pattern-based scanner**: Uses comment-stripped regex matching rather than a full compiler AST for JS/TS/Python; dynamic expressions (e.g. `hasFeature(variable)`) are surfaced as warnings rather than guessed.
- **Static dependency resolution**: Resolves relative imports and `@/` aliases against scanned files; dynamic computed imports and runtime dependency injection are not resolved.
- **Scan caps**: Scans up to `100` eligible source files (`<= 200 KB` each) per repository scan.
- **Target repo tests optional**: Automated target-repository test execution runs only when `RUN_TARGET_TESTS=true` and `node_modules` are vendored; otherwise tests are recorded honestly as `skipped`.
- **GitHub App permissions for PRs**: Opening cleanup PRs requires `contents: write` and `pull_requests: write` on the GitHub App installation.
