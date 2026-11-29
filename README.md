# FlowPin

**FlowPin** is a full-stack feature-flag governance and AI-assisted cleanup platform for **Flagsmith** and **GitHub**. It scans repositories for feature-flag references, maps reverse-dependency impact, identifies stale or unused flags across Flagsmith environments, drafts grounded removal proposals using **Groq**, validates every proposed edit, and opens a GitHub Pull Request only after explicit human approval.

---

## The Problem

Feature flags enable safe progressive delivery, but they rarely get cleaned up after rollout:

- **Flag Debt & Dead Code:** Flags that are 100% enabled across all environments remain hardcoded in application logic for months, cluttering conditional branches and increasing cognitive load.
- **Orphaned / Unused Flags:** Flags remain defined in Flagsmith even after all references have been removed from the codebase (or vice versa, code references flags that no longer exist in Flagsmith).
- **Hidden Blast Radius:** Developers avoid removing old flags because it is hard to tell which downstream modules import or depend on the flagged files.
- **Risky Automation:** Blindly letting an LLM edit code and auto-merge PRs is dangerous—LLMs can hallucinate file paths, invent code snippets, or break syntax.

---

## How FlowPin Solves It

FlowPin enforces a **deterministic, human-in-the-loop cleanup pipeline**:

1. **Scan & Map Impact:** Statically scans repository files (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.py`) for feature-flag calls, resolves relative imports to build a reverse-dependency graph, and matches flags against your connected Flagsmith project.
2. **Detect Stale & Unused Flags:** Cross-references code usage against Flagsmith environment states to surface:
   - **Stale Candidates:** Referenced in code and enabled identically across Flagsmith environments.
   - **Unused Flags:** Defined in Flagsmith with zero references in scanned source code (flagged for manual Flagsmith removal—no PR drafted).
3. **Draft Grounded AI Proposals:** Sends bounded, single-flag context to **Groq** (`llama-3.3-70b-versatile`) to propose minimal code edits removing the stale flag branch.
4. **Validate Before Approval:** Verifies that every AI-proposed file exists in the scan, target snippets match actual source lines, and edited code passes syntax checks. Invalid or ungrounded proposals are flagged for manual review.
5. **Human Approval & PR Creation:** Nothing is committed or pushed until a developer reviews the diff in the UI and clicks **Approve & Open PR**.

### Agent Boundaries
- **Never auto-merges** pull requests.
- **Never modifies Flagsmith** flag states or deletes flags automatically during cleanup.
- **Never executes arbitrary repository code** during scanning or validation.
- **Never commits without human approval** in the Proposal Review UI.

---

## Architecture

```mermaid
flowchart TD
    User["Developer (Browser)"] -->|HTTPS / Session Cookie| UI["React + Vite Dashboard (frontend/)"]
    UI -->|REST API + CSRF Header| API["Express 5 API (src/routes/)"]

    subgraph Backend["FlowPin Backend (src/)"]
        API --> Auth["Auth & Security Middleware\n(GitHub OAuth PKCE, Rate Limit, IDOR)"]
        Auth --> Enc["AES-256-GCM Credential Vault\n(connections.service)"]
        Auth --> ScanJob["Durable ScanJob Queue\n(scanJob.service)"]
        Auth --> Scanner["Static Code Scanner & Impact\n(scanner.service, impact.service)"]
        Scanner --> Stale["Stale & Unused Analyzer\n(staleFlags.service)"]
        Stale --> AI["AI Proposal Service\n(ai.service + groqAiClient)"]
        AI --> Validator["Proposal Grounding & Syntax Validator\n(proposalValidation.service)"]
        Validator --> PR["PR Service\n(pr.service)"]
    end

    subgraph Data["Persistence"]
        DB[("PostgreSQL + Prisma\nUsers, Connections, Scans,\nFlagReferences, Proposals, Jobs")]
    end

    subgraph External["External Services"]
        GH["GitHub App & REST / Git Data API\n(Trees, Blobs, Commits, PRs, Webhooks)"]
        FS["Flagsmith Management API\n(Projects, Environments, Features, States)"]
        Groq["Groq API\n(llama-3.3-70b-versatile JSON mode)"]
    end

    Enc <--> DB
    ScanJob <--> DB
    Scanner <--> DB
    AI <--> DB
    PR <--> DB

    Scanner <-->|Read Repo Tree & Files| GH
    PR -->|Create Branch, Commit & PR| GH
    GH -->|Push & PR Webhooks| API
    Scanner <-->|Fetch Flags & Env States| FS
    AI <-->|Single-Flag Context Prompt| Groq
```

---

## Key Features

- **Multi-User Auth & Credential Isolation:** GitHub OAuth PKCE login with `HttpOnly` sessions and per-user AES-256-GCM encrypted storage for GitHub App installations and Flagsmith API tokens (supports key rotation via `FLOWPIN_ENCRYPTION_KEY_PREVIOUS`).
- **Explainable Scan Reports:** Plain-language scan summaries, matched vs. unmatched reference breakdown, dynamic flag call warnings, and interactive direct vs. inferred dependency impact graphs.
- **Durable Scan Queue & Webhooks:** PostgreSQL-backed `ScanJob` queue with bounded retries and GitHub webhook HMAC-SHA256 verification + delivery deduplication.
- **Groq AI Cleanup Workflow:** Bounded context budget (~24,000 chars), one flag per request, retry with `Retry-After` handling, unified diff generation, and strict validation.
- **Built-in Demo Mode & Playground:** Run FlowPin locally with zero external accounts or database using `DEMO_MODE=true`, and test scanning against the included `playground/checkout-app/` sample app.

---

## Project Structure

```text
flowpin/
├── src/
│   ├── config/          # Zod-validated env config & Prisma client
│   ├── controllers/     # Express route handlers
│   ├── demo/            # In-memory fake clients & seed repo for DEMO_MODE
│   ├── integrations/    # GitHub (Octokit), Flagsmith, and Groq AI clients
│   ├── middlewares/     # Auth, CSRF, rate limiting, error handling, validation
│   ├── repositories/    # Prisma data-access layer
│   ├── routes/          # API routes (auth, github, flagsmith, scans, proposals, webhooks, workflow)
│   ├── services/        # Scanner, impact graph, stale detection, AI, validation, PR, scan jobs
│   └── utils/           # Static code analyzer, AES-256-GCM crypto, logger, errors
├── frontend/
│   └── src/
│       ├── api/         # Typed fetch client (flowpinApi.ts)
│       └── components/  # Dashboard, ScanReportPanel, ProposalReviewPanel, GitHub/Flagsmith UI
├── prisma/              # PostgreSQL schema & migrations
├── playground/          # Built-in sample app (checkout-app) for testing flag scans
├── tests/               # Unit, route, security, fixture, and workflow tests
└── scripts/             # Demo runner script (demo.mjs)
```

---

## Environment Variables

Copy `.env.example` to `.env` and configure the required values:

| Variable | Description |
| --- | --- |
| `PORT` | Backend server port (default `3000`) |
| `APP_BASE_URL` / `FRONTEND_URL` / `CORS_ORIGIN` | Backend & Vite frontend URLs |
| `DATABASE_URL` | PostgreSQL connection string for Prisma |
| `FLOWPIN_ENCRYPTION_KEY` | 64-char hex (32-byte) key for AES-256-GCM credential encryption |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` / `GITHUB_OAUTH_CALLBACK_URL` | GitHub OAuth app credentials for user login |
| `GITHUB_APP_SLUG` / `GITHUB_APP_ID` / `GITHUB_PRIVATE_KEY_PATH` / `GITHUB_WEBHOOK_SECRET` | GitHub App credentials for repo scanning, webhooks, and PR creation (requires `Contents: Read & write` and `Pull requests: Read & write`) |
| `GROQ_API_KEY` | Groq API key for AI cleanup proposals |
| `AI_MODEL` | Groq model ID (default `llama-3.3-70b-versatile`) |
| `DEMO_MODE` | Set `true` to run with in-memory demo data and fake GitHub/Flagsmith/AI clients |

---

## Setup & Scripts

```bash
# Install dependencies
npm install
npm --prefix frontend install

# Generate Prisma client & apply database migrations
npm run prisma:generate
npm run prisma:migrate

# Run backend + frontend in development
npm run dev
npm run frontend:dev

# Or run zero-config Demo Mode (no PostgreSQL or API keys required)
npm run demo

# Typecheck, test, and build
npm run typecheck
npm test
npm run frontend:build
```

---

## Known Limitations

- **Regex-Based Static Scanner:** Detects explicit single-line flag calls (e.g., `flagsmith.hasFeature("flag")`, `hasFeature("flag")`); dynamic variable flag names are surfaced as warnings rather than resolved.
- **Scan Caps:** Scans up to **100** source files and skips files larger than **200 KB**, binaries, and default test/build/fixture directories.
- **Static Relative Imports:** Dependency impact analysis resolves relative ES imports, CommonJS `require`, `@/` aliases, and Python relative imports; dynamic imports and runtime DI are not resolved.
- **Syntax-Only Validation:** AI cleanup proposals are validated for grounded file paths, exact snippet matching, and valid syntax; FlowPin does not execute target repository test suites by default.
