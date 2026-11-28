# FlowPin

FlowPin connects **Flagsmith** feature flags and **GitHub** repository metadata so workflows can pin (snapshot) feature flag values at startup, persist them in **MongoDB**, and reuse them consistently across services until completion.

---

## Database Selection

FlowPin uses **MongoDB** (with **Mongoose**).

**Why MongoDB:**
- Each workflow snapshot stores a nested `repository` object alongside a dynamic `flags` map whose keys and value types vary by Flagsmith project and environment. MongoDB's document model stores this naturally without rigid join tables or schema migrations per flag.
- Mongoose provides schema-level validation (`snapshotId` UUID format, `status` enum), automatic `createdAt` / `updatedAt` timestamps, unique constraints, and query indexes (`status`, `repository.fullName`, `createdAt`).

---

## Prerequisites & Setup

### 1. Prerequisites

- **Node.js** v20+
- **MongoDB** (local MongoDB Community Server or MongoDB Atlas)

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy `.env.example` to `.env` and fill in your credentials:

```env
PORT=3000

# MongoDB Database
MONGODB_URI=mongodb://127.0.0.1:27017/flowpin
MONGODB_DB_NAME=flowpin

# Flagsmith Management API
FLAGSMITH_API_URL=https://api.flagsmith.com
FLAGSMITH_API_TOKEN=your_management_api_token
FLAGSMITH_PROJECT_ID=your_project_id

# GitHub App Integration
GITHUB_APP_ID=your_github_app_id
GITHUB_INSTALLATION_ID=your_github_installation_id
GITHUB_PRIVATE_KEY_PATH=keys/your-app.private-key.pem
GITHUB_OWNER=your_github_username_or_org
GITHUB_REPO=your_repository_name
```

Required credentials:
- **MongoDB**: Connection URI in `MONGODB_URI` (optional `MONGODB_DB_NAME`, optional `MONGODB_TIMEOUT_MS`). The server connects to MongoDB on startup and fails fast if the database is unavailable.
- **Flagsmith Management API Token**: Organisation API Key (`Organisation -> API Access`), sent as `Authorization: Api-Key <token>`. Never expose this on the frontend.
- **GitHub App**: App ID, Installation ID, and `.pem` private key stored locally in `keys/` (gitignored).

### 4. Start the server

```bash
npm start
# or during development:
npm run dev
```

Default URL: `http://localhost:3000`. The server closes its HTTP listener and MongoDB connection gracefully on `SIGINT` / `SIGTERM`.

---

## Workflow Snapshot Schema (`workflow_snapshots`)

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `snapshotId` | `String` | Required, unique index, valid UUID (exposed as `id` in API JSON) |
| `workflowName` | `String` | Required, trimmed (`1..120` chars) |
| `environmentId` | `Number` | Required, positive integer |
| `repository` | `Object` | `{ id, owner, name, fullName, defaultBranch, branch, commitSha, htmlUrl }` |
| `flags` | `Object` | Map `{ [flagName]: { featureId, type, enabled, value } }` |
| `status` | `String` | Enum: `active`, `completed`, `failed`, `cancelled` (default `active`) |
| `completedAt` | `Date \| null` | Set when `status` transitions to `completed` |
| `createdAt` / `updatedAt` | `Date` | Managed automatically by Mongoose `timestamps: true` |

Indexes: `{ snapshotId: 1 }` (unique), `{ status: 1, createdAt: -1 }`, `{ "repository.fullName": 1, createdAt: -1 }`, `{ createdAt: -1 }`.

---

## API Endpoints

### Health

- `GET /health`
  ```json
  {
    "status": "success",
    "message": "FlagPin backend is running",
    "database": { "connected": true, "state": "connected" }
  }
  ```

### Flagsmith Management API (`/api/integrations/flagsmith`)

- `GET /api/integrations/flagsmith/flags` — Normalized project, environments (without `api_key`), and project-level features.
- `GET /api/integrations/flagsmith/flags/:featureId` — Single normalized feature flag definition.
- `POST /api/integrations/flagsmith/flags` — Create a project-level feature flag.
  - Body: `{ "name": "new_checkout", "description": "Optional", "type": "STANDARD", "defaultEnabled": false, "initialValue": null }`
- `PATCH /api/integrations/flagsmith/flags/:featureId` — Update global feature flag definition (`name`, `description`, `defaultEnabled`, `initialValue`, `isArchived`).
- `GET /api/integrations/flagsmith/environments/:environmentId/flags` — List default environment-specific feature states.
- `PATCH /api/integrations/flagsmith/environments/:environmentId/flags/:featureId/state` — Enable/disable or update value for a feature in a specific environment.
  - Body: `{ "enabled": true, "featureStateValue": "optional_value" }`

### GitHub Integration (`/api/integrations/github`)

- `GET /api/integrations/github/repository` (optional `?owner=...&repo=...`) — Repository metadata and latest commit SHA.
- `GET /api/integrations/github/branches` (optional `?owner=...&repo=...`) — Repository branches and head commit SHAs.

### FlowPin Persistent Workflow Snapshots (`/api/workflow`)

- `GET /api/workflow/context` (optional `?owner=...&repo=...&branch=...`) — Combined Flagsmith overview and GitHub repository summary.
- `POST /api/workflow/snapshots` — Captures current Flagsmith environment flag states + GitHub repository/branch/commit SHA and persists a snapshot in MongoDB.
  - Request body:
    ```json
    {
      "environmentId": 101,
      "workflowName": "checkout-deploy",
      "branch": "main"
    }
    ```
  - Response (`201 Created`):
    ```json
    {
      "success": true,
      "data": {
        "id": "11111111-1111-4111-8111-111111111111",
        "workflowName": "checkout-deploy",
        "status": "active",
        "environmentId": 101,
        "repository": {
          "id": 99,
          "owner": "waqas60",
          "name": "flowpin",
          "fullName": "waqas60/flowpin",
          "defaultBranch": "main",
          "branch": "main",
          "commitSha": "abc123def456",
          "htmlUrl": "https://github.com/waqas60/flowpin"
        },
        "flags": {
          "new_checkout": {
            "featureId": 1,
            "type": "STANDARD",
            "enabled": true,
            "value": null
          }
        },
        "createdAt": "2026-11-28T10:00:00.000Z",
        "updatedAt": "2026-11-28T10:00:00.000Z",
        "completedAt": null
      }
    }
    ```
- `GET /api/workflow/snapshots` (optional `?status=active&repo=owner/name`) — Lists persisted workflow snapshots ordered newest first.
- `GET /api/workflow/snapshots/:snapshotId` — Retrieves a snapshot by UUID (`404 SNAPSHOT_NOT_FOUND` if missing).
- `PATCH /api/workflow/snapshots/:snapshotId/status` — Updates snapshot `status` (`active`, `completed`, `failed`, `cancelled`).
- `PATCH /api/workflow/snapshots/:snapshotId/complete` — Marks an active workflow snapshot as `completed` and sets `completedAt`.

---

## Error Handling

Central error middleware returns structured JSON without stack traces, database URIs, API tokens, or private keys:

```json
{
  "success": false,
  "error": {
    "code": "DATABASE_UNAVAILABLE",
    "message": "Database connection is not ready"
  }
}
```

- `400`: `INVALID_JSON`, `INVALID_BODY`, `INVALID_PARAMETER`, `VALIDATION_ERROR`, `SNAPSHOT_VALIDATION_ERROR`, `FLAGSMITH_BAD_REQUEST`, `GITHUB_VALIDATION_ERROR`
- `401` / `403`: `FLAGSMITH_UNAUTHORIZED`, `FLAGSMITH_FORBIDDEN`, `GITHUB_UNAUTHORIZED`, `GITHUB_FORBIDDEN`
- `404`: `ROUTE_NOT_FOUND`, `ENVIRONMENT_NOT_FOUND`, `FEATURE_STATE_NOT_FOUND`, `SNAPSHOT_NOT_FOUND`, `FLAGSMITH_NOT_FOUND`, `GITHUB_NOT_FOUND`
- `409`: `DUPLICATE_SNAPSHOT_ID`
- `429`: `FLAGSMITH_RATE_LIMITED`, `GITHUB_RATE_LIMITED`
- `500`: `CONFIGURATION_ERROR` / `MISSING_*` / `INVALID_*`, `INTERNAL_ERROR`
- `502` / `503` / `504`: `FLAGSMITH_*`, `GITHUB_*`, `DATABASE_CONNECTION_FAILED`, `DATABASE_UNAVAILABLE`, `DATABASE_OPERATION_FAILED`

---

## Testing

### Unit & mocked persistence tests (no external services required)

```bash
npm test
```

Runs `tests/flagsmith.test.js`, `tests/github-workflow.test.js`, and `tests/database.test.js` (`26` tests across `8` suites).

### Real MongoDB persistence integration test

Set `MONGODB_TEST_URI` to an isolated test database and run:

```bash
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/flowpin_test npm run test:db
```

---

## Known Limitations

- **Live external verification**: Live Flagsmith verification requires `FLAGSMITH_API_TOKEN` / `FLAGSMITH_PROJECT_ID`, and live MongoDB restart-persistence verification requires a running MongoDB instance (`MONGODB_URI` / `MONGODB_TEST_URI`). Neither is configured in the current environment yet.
- **Not yet implemented**: GitHub webhooks, source-code feature-flag scanning, dependency impact analysis, and frontend dashboard UI.
