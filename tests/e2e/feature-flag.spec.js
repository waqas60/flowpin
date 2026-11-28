import { test, expect } from '@playwright/test';

const demoUrl = new URL(
  '../../examples/feature-flag-demo/index.html',
  import.meta.url,
).href;

test('flag ON shows New Checkout', async ({ page }) => {
  await page.addInitScript(() => {
    window.__FLAG_OVERRIDES__ = { new_checkout: true };
  });
  await page.goto(demoUrl);

  await expect(page.getByText('New Checkout')).toBeVisible();
  await expect(page.getByText('Old Checkout')).not.toBeVisible();
});

test('flag OFF shows Old Checkout', async ({ page }) => {
  await page.addInitScript(() => {
    window.__FLAG_OVERRIDES__ = { new_checkout: false };
  });
  await page.goto(demoUrl);

  await expect(page.getByText('Old Checkout')).toBeVisible();
  await expect(page.getByText('New Checkout')).not.toBeVisible();
});