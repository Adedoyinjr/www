import { test, expect } from '@playwright/test';
import { smokeChecks } from '../src/routes/selectors';

/**
 * Smoke selection is generated from the typed route inventory. Every route
 * that opts into smoke is navigated, including invalid dynamic fixtures and
 * redirect-only paths; redirect cases must land on their target and page cases
 * must render without the route-error fallback.
 */
test.describe('Route inventory smoke', () => {
  for (const check of smokeChecks()) {
    test(`${check.label} [${check.path}]`, async ({ page }) => {
      if (check.routeId === 'nameProfile') {
        // Name lookups hit Soroban; fail fast so the profile renders its
        // not-found state instead of waiting on testnet rate limits.
        await page.route('**/soroban-testnet.stellar.org/**', (route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              error: { code: -32600, message: 'not found' },
            }),
          }),
        );
      }

      await page.goto(check.path);

      if (check.kind === 'redirect') {
        await page.waitForURL((url) => url.pathname === check.expectsRedirectTo, {
          timeout: 10_000,
        });
      }

      await expect(page.locator('main')).toBeVisible();
      await expect(page.getByText('This page failed to load')).toHaveCount(0, {
        timeout: 10_000,
      });
    });
  }
});
