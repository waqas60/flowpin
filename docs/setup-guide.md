# FlowPin — Beginner Setup Guide

This guide walks through configuring FlowPin step by step on Windows for real-world local testing.

---

## Order of Setup

1. **PostgreSQL** — Local database + Prisma migrations (`DATABASE_URL`, `TEST_DATABASE_URL`)
2. **GitHub App** — Verify App ID, Installation ID, Private Key, permissions, and repository access
3. **Flagsmith** — Project ID, API URL, and Organisation Management API Token
4. **GitHub Webhooks** — Local tunnel (`cloudflared` or `ngrok`), webhook secret, and push event verification
5. **Frontend & Backend** — CORS, ports, starting both servers, and testing every dashboard section

---

## Step 1 — Install PostgreSQL on Windows

- **Command (PowerShell)**:
  ```powershell
  winget install PostgreSQL.PostgreSQL.16
  ```
- During installation (or via the installer wizard), choose a password for the `postgres` superuser and keep the default port `5432`.
- Verify installation in a **new** PowerShell window:
  ```powershell
  psql --version
  ```

*(Additional steps are tracked interactively and updated as each step is verified.)*
