# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: feature-flag.spec.js >> flag OFF shows Old Checkout
- Location: tests/e2e/feature-flag.spec.js:18:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Old Checkout')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('Old Checkout') with timeout 5000ms
  - waiting for getByText('Old Checkout')

```

```yaml
- heading "Feature Flag Demo" [level=1]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | 
  3  | const demoUrl = new URL(
  4  |   '../../examples/feature-flag-demo/index.html',
  5  |   import.meta.url,
  6  | ).href;
  7  | 
  8  | test('flag ON shows New Checkout', async ({ page }) => {
  9  |   await page.addInitScript(() => {
  10 |     window.__FLAG_OVERRIDES__ = { new_checkout: true };
  11 |   });
  12 |   await page.goto(demoUrl);
  13 | 
  14 |   await expect(page.getByText('New Checkout')).toBeVisible();
  15 |   await expect(page.getByText('Old Checkout')).not.toBeVisible();
  16 | });
  17 | 
  18 | test('flag OFF shows Old Checkout', async ({ page }) => {
  19 |   await page.addInitScript(() => {
  20 |     window.__FLAG_OVERRIDES__ = { new_checkout: false };
  21 |   });
  22 |   await page.goto(demoUrl);
  23 | 
> 24 |   await expect(page.getByText('Old Checkout')).toBeVisible();
     |                                                ^ Error: expect(locator).toBeVisible() failed
  25 |   await expect(page.getByText('New Checkout')).not.toBeVisible();
  26 | });
```