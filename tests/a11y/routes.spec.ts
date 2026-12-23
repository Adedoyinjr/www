import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { a11yChecks } from '../../src/routes/selectors';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

/**
 * Accessibility selection is generated from the typed route inventory.
 * Redirect-only paths and invalid dynamic fixtures are not pages, so they are
 * excluded; every page that opted into a11y is scanned, including /pay and
 * /history aliases and the app-only pages.
 */
test.describe('Route inventory accessibility', () => {
  for (const check of a11yChecks()) {
    test(`axe: ${check.label} [${check.path}]`, async ({ page }) => {
      if (check.routeId === 'nameProfile') {
        // Name lookups hit Soroban; fail fast so the profile renders its
        // "not found" state instead of waiting on testnet rate limits.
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
      await expect(page.locator('main')).toBeVisible();

      const results = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();

      const seriousOrCritical = results.violations.filter(
        (violation) => violation.impact === 'critical' || violation.impact === 'serious',
      );

      if (seriousOrCritical.length > 0) {
        console.log(JSON.stringify(seriousOrCritical, null, 2));
      }

      expect(seriousOrCritical).toEqual([]);
    });
  }
});
