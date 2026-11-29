# Live test (FlowPin + waqas60/flowpin)

## A. One-time setup
1. Push the folder:
   `git add playground && git commit -m "Add playground test app" && git push`
2. In Flagsmith, create `legacy_checkout` ON in every environment and `old_banner` in any state.
3. Give the GitHub App `contents: write` and `pull_requests: write` on `waqas60/flowpin`.
4. Set `GROQ_API_KEY` and a valid `AI_MODEL` in `.env`.

## B. Run
1. Open FlowPin, sync repositories, and select `waqas60/flowpin` on `main`.
2. Enter `playground/checkout-app` in **Scan folder**.
3. Click **Scan Repository**.

## C. Expected
- `legacy_checkout`: 2 direct references (`checkout.js`, `payment.js`) and inferred `index.js`.
- `legacy_checkout` is stale; `old_banner` is unused and has no PR button.
- Approval creates `flowpin/remove-flag-legacy_checkout`, commits only scoped files, opens a PR, and merges nothing.
- Approving again returns the same open PR. Flagsmith is unchanged.

## Troubleshooting

| Problem | Fix |
|---|---|
| 403 on write | Add GitHub App `contents: write` and `pull_requests: write` permissions |
| Model not found | Set `AI_MODEL` to a model listed by Groq |
| `legacy_checkout` unmatched | Check flag name and connected Flagsmith project |
| No stale candidate | Enable the flag identically in every environment |
| 0 files scanned | Push playground and verify the scan folder path |

After testing, close the PR and delete the branch.
