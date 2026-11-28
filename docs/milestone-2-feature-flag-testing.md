# Milestone 2: Basic Feature Flag Testing

## Demo app
A local page in `examples/feature-flag-demo/` that shows a checkout message
based on a feature flag. It does not connect to a real Flagsmith account.

## Feature flag
Name: `new_checkout` (default: OFF)

- ON: the page shows "New Checkout".
- OFF: the page shows "Old Checkout".

Tests override the flag locally through `window.__FLAG_OVERRIDES__`.

## Run the Playwright tests
    npm install
    npx playwright install chromium
    npm run test:e2e

## Results
- Flag ON test: PASS
- Flag OFF test: PASS
- Existing tests (`npm test`): 11 passed, 0 failed
