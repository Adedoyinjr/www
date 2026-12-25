import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import {
  SITE_ORIGIN,
  canonicalPathFor,
  isPage,
  isRedirect,
  resolveRouteEntry,
  robotsMetaFor,
  routes,
} from '../src/routes/manifest';
import {
  a11yChecks,
  buildRobotsTxt,
  buildSitemapXml,
  lighthouseChecks,
  robotsDisallowPaths,
  smokeChecks,
  sitemapEntries,
} from '../src/routes/selectors';
import { validateRouteManifest } from '../src/routes/validate';

const baseArg = process.argv.find((arg) => arg.startsWith('--base='));
const base = (baseArg?.split('=')[1] ?? process.env.BASE_URL ?? 'http://127.0.0.1:4173').replace(
  /\/$/,
  '',
);
const baseUrl = new URL(base);
const failures: string[] = [];

function fail(message: string): void {
  failures.push(message);
  console.error(`  ✗ ${message}`);
}

function isManagedPath(pathname: string): boolean {
  const resolved = resolveRouteEntry(pathname);
  // The catch-all wildcard is a redirect, not a page destination; internal
  // links must point at an explicit route, not at the fallback.
  return Boolean(resolved && resolved.route.path !== '*');
}

function isAsset(pathname: string): boolean {
  const cleaned = pathname.replace(/^\/+/, '');
  if (cleaned === '') return true;
  return existsSync(resolve('dist', cleaned)) || existsSync(resolve('public', cleaned));
}

async function waitForAttribute(
  page: import('playwright').Page,
  selector: string,
  attribute: 'href' | 'content',
  expected: string,
  description: string,
): Promise<void> {
  try {
    await page.waitForFunction(
      ({ selector, attribute, expected }) =>
        document.querySelector(selector)?.getAttribute(attribute) === expected,
      { selector, attribute, expected },
      { timeout: 5_000 },
    );
  } catch {
    fail(`${description} did not appear in the rendered head metadata.`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage();

try {
  const inventoryErrors = validateRouteManifest();
  if (inventoryErrors.length > 0) {
    fail(
      `route inventory is invalid:\n${inventoryErrors.map((error) => `    ${error}`).join('\n')}`,
    );
  }

  // Name profiles hit Soroban; fail fast with the app's not-found state so
  // metadata/link checks do not depend on testnet availability.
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

  for (const check of smokeChecks()) {
    console.log(`✓ ${check.label} (${check.path})`);

    await page.goto(new URL(check.path, base).toString(), { waitUntil: 'domcontentloaded' });

    if (check.kind === 'redirect') {
      await page.waitForURL((url) => url.pathname === check.expectsRedirectTo, {
        timeout: 10_000,
      });
    }

    await page.waitForSelector('main', { timeout: 10_000 });

    if ((await page.getByText('This page failed to load').count()) > 0) {
      fail(`${check.path}: route chunk failed to load`);
      continue;
    }

    const finalUrl = new URL(page.url());
    const resolved = resolveRouteEntry(finalUrl.pathname);
    if (!resolved) {
      fail(`${check.path}: no route inventory entry for ${finalUrl.pathname}`);
      continue;
    }

    const expectedCanonical = new URL(
      canonicalPathFor(resolved.route, resolved.params),
      SITE_ORIGIN,
    ).toString();
    const expectedRobots = robotsMetaFor(resolved.route.policy.indexable);

    await waitForAttribute(
      page,
      'link[rel="canonical"]',
      'href',
      expectedCanonical,
      `${check.path}: canonical`,
    );
    await waitForAttribute(
      page,
      'meta[name="robots"]',
      'content',
      expectedRobots,
      `${check.path}: robots`,
    );

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    if (canonical !== expectedCanonical) {
      fail(`${check.path}: canonical "${canonical}" != "${expectedCanonical}"`);
    }
    const robots = await page.locator('meta[name="robots"]').getAttribute('content');
    if (robots !== expectedRobots) {
      fail(`${check.path}: robots "${robots}" != "${expectedRobots}"`);
    }

    if (check.kind === 'page' && finalUrl.pathname !== check.path) {
      fail(`${check.path}: page landed on ${finalUrl.pathname} instead of rendering its own URL`);
    }

    const hrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]'))
        .map((anchor) => anchor.getAttribute('href'))
        .filter((href): href is string => Boolean(href)),
    );

    const seen = new Set<string>();
    for (const href of hrefs) {
      if (
        href.startsWith('#') ||
        href.startsWith('mailto:') ||
        href.startsWith('tel:') ||
        href.startsWith('javascript:')
      ) {
        continue;
      }

      let url: URL;
      try {
        url = new URL(href, base);
      } catch {
        continue;
      }
      if (url.origin !== baseUrl.origin) continue;

      const key = `${url.pathname}${url.search}${url.hash}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (isManagedPath(url.pathname) || isAsset(url.pathname)) continue;
      fail(`${check.path}: internal link to unmanaged path ${url.pathname}${url.search}`);
    }
  }

  const sitemap = await fetch(new URL('/sitemap.xml', base)).then((response) => response.text());
  if (sitemap !== buildSitemapXml(SITE_ORIGIN)) {
    fail('/sitemap.xml does not match the route inventory');
  }

  const robots = await fetch(new URL('/robots.txt', base)).then((response) => response.text());
  if (robots !== buildRobotsTxt(SITE_ORIGIN)) {
    fail('/robots.txt does not match the route inventory');
  }

  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  if (new Set(locs).size !== locs.length) {
    fail('sitemap contains duplicate URLs');
  }
  for (const loc of locs) {
    const pathname = new URL(loc).pathname;
    const resolved = resolveRouteEntry(pathname);
    if (
      !resolved ||
      isRedirect(resolved.route) ||
      !resolved.route.policy.indexable ||
      !resolved.route.policy.includeInSitemap
    ) {
      fail(`sitemap contains a non-indexable or redirect-only path: ${pathname}`);
    }
  }
  for (const entry of sitemapEntries()) {
    if (!locs.includes(new URL(entry.path, SITE_ORIGIN).toString())) {
      fail(`sitemap is missing eligible page ${entry.path}`);
    }
  }

  const disallows = [...robots.matchAll(/^Disallow: (\S+)$/gm)].map((match) => match[1]);
  const expectedDisallows = robotsDisallowPaths();
  if (JSON.stringify(disallows) !== JSON.stringify(expectedDisallows)) {
    fail(
      `robots disallows [${disallows.join(', ')}] != inventory [${expectedDisallows.join(', ')}]`,
    );
  }
  if (disallows.includes('*')) fail('robots disallows the catch-all wildcard.');
  for (const path of disallows) {
    const resolved = resolveRouteEntry(path);
    if (!resolved) {
      fail(`robots disallows an unmanaged path: ${path}`);
      continue;
    }
    if (resolved.route.path === '*') continue;
    if (isPage(resolved.route) && resolved.route.policy.indexable) {
      fail(`robots disallows an indexable page: ${path}`);
    }
  }
  for (const route of routes) {
    if (isPage(route) && route.kind === 'static' && !route.policy.indexable) {
      if (!disallows.includes(route.path)) {
        fail(`robots does not disallow non-indexable page ${route.path}`);
      }
    }
  }

  for (const check of a11yChecks()) {
    if (check.kind !== 'page') fail('accessibility selection includes a redirect-only check.');
  }
  for (const check of lighthouseChecks()) {
    if (check.kind !== 'page') fail('Lighthouse selection includes a redirect-only check.');
    const resolved = resolveRouteEntry(check.path);
    if (
      !resolved ||
      resolved.route.id !== check.routeId ||
      !resolved.route.policy.indexable ||
      !resolved.route.policy.includeInLighthouse
    ) {
      fail(`Lighthouse URL is not an eligible inventory page: ${check.path}`);
    }
  }
  if (!smokeChecks().some((check) => check.kind === 'redirect')) {
    fail('smoke selection does not include redirect-only cases.');
  }
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} link/metadata check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log(
    '\nLink/metadata check OK: every smoke route, canonical, robots tag, internal link, sitemap, and robots.txt is inventory-driven.',
  );
}
