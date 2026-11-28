# FlowPin

FlowPin connects **Flagsmith** feature flags and **GitHub** repository metadata so workflows can pin (snapshot) feature flag values at startup and reuse them consistently across services until completion.

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your credentials:

```env
PORT=3000

FLAGSMITH_API_URL=https://api.flagsmith.com
FLAGSMITH_API_TOKEN=your_management_api_token
FLAGSMITH_PROJECT_ID=your_project_id

GITHUB_APP_ID=your_github_app_id
GITHUB_INSTALLATION_ID=your_github_installation_id
GITHUB_PRIVATE_KEY_PATH=keys/your-app.private-key.pem
GITHUB_OWNER=your_github_username_or_org
GITHUB_REPO=your_repository_name
```

Required credentials:
- **Flagsmith Management API Token**: Organisation API Key from Flagsmith (`Organisation -> API Access`), sent as `Authorization: Api-Key <token>`. Never expose this on the frontend.
- **GitHub App**: App ID, Installation ID, and `.pem` private key stored locally in `keys/` (gitignored).

### 3. Run the server

```bash
npm start
# or during development:
npm run dev
```

Default URL: `http://localhost:3000`

### 4. Run unit & integration tests

```bash
npm test
```

Uses Node.js's built-in test runner (`node --test`) with mocked HTTP/Octokit responses (`21` tests across `6` suites).

---

## API Endpoints

### Health

- `GET /health` -> `{ "status": "success", "message": "FlagPin backend is running" }`

### Flagsmith Management API (`/api/integrations/flagsmith`)

- `GET /api/integrations/flagsmith/flags`
  - Returns normalized project, environments (without `api_key`), and project-level features.
- `GET /api/integrations/flagsmith/flags/:featureId`
  - Returns a single normalized feature flag definition.
- `POST /api/integrations/flagsmith/flags`
  - Creates a project-level feature flag.
  - Body: `{ "name": "new_checkout", "description": "Optional", "type": "STANDARD", "defaultEnabled": false, "initialValue": null }`
- `PATCH /api/integrations/flagsmith/flags/:featureId`
  - Updates a global feature flag definition (`name`, `description`, `defaultEnabled`, `initialValue`, `isArchived`).
- `GET /api/integrations/flagsmith/environments/:environmentId/flags`
  - Lists default environment-specific feature states for the environment.
- `PATCH /api/integrations/flagsmith/environments/:environmentId/flags/:featureId/state`
  - Enables/disables or sets the value of a feature flag in a specific environment.
  - Body: `{ "enabled": true, "featureStateValue": "optional_value" }`

### GitHub Integration (`/api/integrations/github`)

- `GET /api/integrations/github/repository` (optional `?owner=...&repo=...`)
  - Returns normalized repository metadata and the latest commit SHA on the default branch.
- `GET /api/integrations/github/branches` (optional `?owner=...&repo=...`)
  - Lists repository branches and head commit SHAs.

### FlowPin Workflow Snapshots (`/api/workflow`)

- `GET /api/workflow/context` (optional `?owner=...&repo=...`)
  - Combines the Flagsmith overview and GitHub repository summary.
- `POST /api/workflow/snapshots`
  - Pins current Flagsmith environment flag states alongside the GitHub repository commit SHA.
  - Body: `{ "environmentId": 101, "workflowName": "checkout-deploy" }` (optional `owner`, `repo`)
- `GET /api/workflow/snapshots`
  - Lists recorded workflow snapshots.
- `GET /api/workflow/snapshots/:snapshotId`
  - Retrieves a single workflow snapshot by UUID.
- `PATCH /api/workflow/snapshots/:snapshotId/complete`
  - Marks an active workflow snapshot as `completed`.

---

## Response & Error Format

Success responses return:

```json
{
  "success": true,
  "data": {}
}
```

Error responses are handled centrally and never expose stack traces, API tokens, or private keys:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid feature flag payload",
    "details": ["name is required and must be a non-empty string"]
  }
}
```

Common error codes:
- `400`: `INVALID_JSON`, `INVALID_BODY`, `INVALID_PARAMETER`, `VALIDATION_ERROR`, `FLAGSMITH_BAD_REQUEST`, `GITHUB_VALIDATION_ERROR`
- `401` / `403`: `FLAGSMITH_UNAUTHORIZED`, `FLAGSMITH_FORBIDDEN`, `GITHUB_UNAUTHORIZED`, `GITHUB_FORBIDDEN`
- `404`: `ROUTE_NOT_FOUND`, `ENVIRONMENT_NOT_FOUND`, `FEATURE_STATE_NOT_FOUND`, `SNAPSHOT_NOT_FOUND`, `FLAGSMITH_NOT_FOUND`, `GITHUB_NOT_FOUND`
- `429`: `FLAGSMITH_RATE_LIMITED`, `GITHUB_RATE_LIMITED`
- `500`: `CONFIGURATION_ERROR` / `MISSING_*` / `INVALID_*`, `INTERNAL_ERROR`
- `502` / `504`: `FLAGSMITH_NETWORK_ERROR`, `FLAGSMITH_UPSTREAM_ERROR`, `FLAGSMITH_TIMEOUT`, `GITHUB_NETWORK_ERROR`, `GITHUB_UPSTREAM_ERROR`

---

## Current Limitations

- **Workflow snapshot persistence**: Snapshots are stored in memory and reset on server restart (database persistence is planned for the remaining 30%).
- **Live Flagsmith verification**: Flagsmith endpoints are verified via mocked HTTP tests; live verification against `api.flagsmith.com` requires setting `FLAGSMITH_API_TOKEN` and `FLAGSMITH_PROJECT_ID` in `.env`.
- **Not yet implemented**: GitHub webhooks, source-code feature-flag scanning, persistent database storage, and frontend dashboard UI.
