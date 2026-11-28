# FlowPin — Self-Testing Guide (`waqas60/flowpin`)

Follow these 10 steps to test FlowPin against its own GitHub repository (`waqas60/flowpin`) using the dashboard at **http://localhost:5173/**.

---

### Step 1 — Open the FlowPin Dashboard
- **What to click:** Open `http://localhost:5173/` in your browser.
- **What should happen:** The page loads without blank screens.
- **Expected result:** Top-right badge shows **`PostgreSQL: connected`**.
- **Failure indicator:** Badge shows `Checking backend...` or red `PostgreSQL: disconnected` (backend isn't running or `.env` `DATABASE_URL` is wrong).

### Step 2 — Select `waqas60/flowpin`
- **What to click:** Under **GitHub Repositories & Webhooks**, open the **Repository** dropdown and choose **`waqas60/flowpin`**.
- **What should happen:** FlowPin fetches repository metadata via your GitHub App.
- **Expected result:** Green badge `waqas60/flowpin`, branch name, and commit SHA appear.
- **Failure indicator:** Red error alert (check `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID`, or `keys/private-key.pem`).

### Step 3 — Select the Testing Branch
- **What to click:** Open the **Branch** dropdown and choose **`flowpin-self-testing`** (once pushed to GitHub; otherwise `main`).
- **What should happen:** FlowPin fetches the latest commit SHA for that branch.
- **Expected result:** Commit SHA updates to match the head commit of the selected branch.
- **Failure indicator:** Branch dropdown is empty or shows a `404` GitHub error.

### Step 4 — Run Repository Scan
- **What to click:** Under **Source-Code Flag Scanner & Dependency Impact**, click **Scan Repository**.
- **What should happen:** Backend fetches the Git tree, skips `node_modules`/`dist`/`build`, scans `.ts`/`.tsx`/`.js`/`.py` files, and saves results to PostgreSQL.
- **Expected result:** A new `COMPLETED` scan row appears showing files scanned and total flag references.
- **Failure indicator:** Red error banner or `0` files scanned.

### Step 5 — Inspect Detected Feature Flags
- **What to click:** Click **View Report** on the scan row.
- **What should happen:** **Discovered Flag References** opens on the left.
- **Expected result:** Shows `show_demo_btn`, `new_dashboard`, `beta_checkout`, `new_payment_ui`, and `unused_feature` with exact file paths (`tests/fixtures/self-test/...`) and line numbers. Flags present in Flagsmith show **`Matched`**; `unused_feature` shows **`Unmatched`**.
- **Failure indicator:** Expected fixture files are missing or `README.md` comments appear as flags.

### Step 6 — Inspect Dependency Impact
- **What to click:** Look at **Dependency Impact Analysis** next to the scan results.
- **What should happen:** FlowPin shows direct files vs inferred reverse-dependency files.
- **Expected result:**
  - `new_payment_ui` lists `PaymentButton.tsx` and `PaymentForm.tsx` as **Direct files**, and `Checkout.tsx` as **Inferred impacted** (`depth 1`).
  - `show_demo_btn` lists `DemoButton.tsx` and `DashboardHeader.tsx` as **Direct files**, and `Dashboard.tsx` as **Inferred impacted** (`depth 1`).
  - `unused_feature` shows `none` for inferred impacted files.
- **Failure indicator:** Direct files appear inside inferred impacted files, or unrelated files appear.

### Step 7 — Test Flagsmith Operations
- **What to click:** Under **Flagsmith Environments & Feature Flags**, select **`Development`** and click **Enable** / **Disable** on `show_demo_btn`.
- **What should happen:** Backend calls Flagsmith Management API and updates the environment state.
- **Expected result:** Green success banner appears and the badge flips between `ENABLED` and `DISABLED` (matching `app.flagsmith.com`).
- **Failure indicator:** `401` / `403` error (check `FLAGSMITH_API_TOKEN`).

### Step 8 — Create Workflow Snapshots
- **What to click:** Under **Workflows & PostgreSQL Snapshots**, enter `self-test-release`, click **Pin New Workflow Snapshot**, then click **`Complete`** (or **`Fail`**).
- **What should happen:** FlowPin pins the current Flagsmith environment states + GitHub commit SHA into PostgreSQL.
- **Expected result:** New snapshot row appears with `ACTIVE` status and switches to `COMPLETED` when clicked. Clicking the flags button shows the exact pinned values even if you later flip Flagsmith.
- **Failure indicator:** `503 DATABASE_UNAVAILABLE` or missing flags in snapshot.

### Step 9 — Test Webhook Delivery
- **What to click:** Ensure `ngrok` is running on port `3000`, open **https://github.com/settings/apps** -> **FlowPin** -> **Advanced** -> **Recent Deliveries** -> click **Redeliver** on a `ping` or `push` delivery, then click **Refresh GitHub** on the FlowPin dashboard.
- **What should happen:** GitHub sends an HMAC-SHA256 signed POST to `/api/webhooks/github`; FlowPin verifies the signature and records it in PostgreSQL.
- **Expected result:** Delivery appears in **Recent Webhook Deliveries** with status `processed` (redelivering the same delivery ID a second time is safely deduplicated).
- **Failure indicator:** `401 INVALID_WEBHOOK_SIGNATURE` in GitHub's delivery log (secret mismatch) or connection refused (`ngrok` not running).

### Step 10 — Verify PostgreSQL Persistence
- **What to click / run:** Stop the backend (`Ctrl+C`), start it again (`npm start`), and refresh **http://localhost:5173/**.
- **What should happen:** Dashboard reloads all workflows, snapshots, scans, and webhook deliveries from Neon PostgreSQL.
- **Expected result:** Every snapshot and scan created in Steps 4 and 8 is still present.
- **Failure indicator:** Lists reset to empty after restarting the backend.
