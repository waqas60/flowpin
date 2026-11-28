# FlowPin — End-to-End Functional Testing Checklist

Status values: `Not Started` | `In Progress` | `Configured` | `Verified` | `Blocked`

| # | Functional Test | Status | Verification Type |
| :--- | :--- | :--- | :--- |
| 1 | Connect a GitHub repository | `Verified` | Live read-only check (`waqas60/flowpin`) |
| 2 | Retrieve repository branches | `Verified` | Live read-only check (`1` branch returned) |
| 3 | Retrieve repository source files | `Verified` | Live read-only check (`106` git tree entries returned) |
| 4 | Scan repository source code | `Not Started` | Mocked only; pending live DB + scan check |
| 5 | Identify feature flag usages | `Not Started` | Mocked only; pending live scan check |
| 6 | Display scan results in frontend | `Not Started` | Pending running backend + frontend |
| 7 | Analyze dependency impact | `Not Started` | Mocked only; pending live scan check |
| 8 | Store scan results in PostgreSQL | `Not Started` | Pending live PostgreSQL |
| 9 | Retrieve previous scans from PostgreSQL | `Not Started` | Pending live PostgreSQL |
| 10 | Create and update workflows | `Not Started` | Mocked only; pending live PostgreSQL |
| 11 | Create and retrieve workflow snapshots across restart | `Verified` | Live PostgreSQL (`npm run test:db` on `flowpin_test`) |
| 12 | Receive live GitHub webhook events | `Not Started` | Mocked only; pending tunnel + `GITHUB_WEBHOOK_SECRET` |
| 13 | Verify webhook delivery records in PostgreSQL | `Not Started` | Pending live PostgreSQL + webhook |
| 14 | Fetch Flagsmith projects, environments, and features | `Verified` | Live Flagsmith API (`experiment` project) |
| 15 | Verify frontend reflects real backend data | `Not Started` | Pending live backend + PostgreSQL |
