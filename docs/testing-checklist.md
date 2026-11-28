# FlowPin — End-to-End Functional Testing Checklist

Status values: `Not Started` | `In Progress` | `Configured` | `Verified` | `Blocked`

| # | Functional Test | Status | Verification Type |
| :--- | :--- | :--- | :--- |
| 1 | Connect a GitHub repository | `Verified` | Live read-only check (`waqas60/flowpin`) |
| 2 | Retrieve repository branches | `Verified` | Live read-only check (`1` branch returned) |
| 3 | Retrieve repository source files | `Verified` | Live read-only check (`106` git tree entries returned) |
| 4 | Scan repository source code | `Verified` | Live scan on `waqas60/flowpin` (`flowpin-self-testing`, 64 files) |
| 5 | Identify feature flag usages | `Verified` | Live scan detected 9 clean references (2 matched, 7 unmatched) |
| 6 | Display scan results in frontend | `Configured` | Connected in `ScannerSection.tsx`; ready in browser |
| 7 | Analyze dependency impact | `Verified` | Live scan computed direct & inferred files (`Checkout.tsx`, `Dashboard.tsx`) |
| 8 | Store scan results in PostgreSQL | `Verified` | Live scan persisted to Neon PostgreSQL & `npm run test:db` |
| 9 | Retrieve previous scans from PostgreSQL | `Verified` | Verified via `npm run test:db` & `GET /api/scans` |
| 10 | Create and update workflows | `Not Started` | Mocked only; pending live PostgreSQL |
| 11 | Create and retrieve workflow snapshots across restart | `Verified` | Live PostgreSQL (`npm run test:db` on `flowpin_test`) |
| 12 | Receive live GitHub webhook events | `Not Started` | Mocked only; pending tunnel + `GITHUB_WEBHOOK_SECRET` |
| 13 | Verify webhook delivery records in PostgreSQL | `Not Started` | Pending live PostgreSQL + webhook |
| 14 | Fetch Flagsmith projects, environments, and features | `Verified` | Live Flagsmith API (`experiment` project) |
| 15 | Verify frontend reflects real backend data | `Not Started` | Pending live backend + PostgreSQL |
