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
---
config:
  look: handDrawn
  theme: neutral
---
flowchart TD
    subgraph Client["Frontend & API"]
        direction LR
        Dev(["Developer"]) -->|"UI"| UI["React + Vite\n(Vercel)"]
        UI -->|"REST + Cookie"| API["Express 5 API\n(Auth · AES-256-GCM)"]
    end

    subgraph Core["Cleanup Pipeline (Render)"]
        direction LR
        Scanner["1. Scanner & Impact"] --> Stale["2. Stale Detector"]
        Stale --> AI["3. Groq AI + Validator"]
        AI --> PR["4. Human-Approved PR"]
    end

    subgraph External["Data & External Services"]
        direction LR
        DB[("PostgreSQL\n(Prisma)")]
        GH["GitHub App\n(Octokit)"]
        FS["Flagsmith API"]
        Groq["Groq AI"]
    end

    API --> Core
    Core <--> DB
    Scanner <--> GH
    PR --> GH
    Scanner <--> FS
    AI <--> Groq
```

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
```
