import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { SITE_ORIGIN, canonicalPathFor, resolveRouteEntry } from '../src/routes/manifest';
import { buildRobotsTxt, buildSitemapXml, smokeChecks } from '../src/routes/selectors';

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

function isManagedOrAsset(pathname: string): boolean {
  if (resolveRouteEntry(pathname)) return true;

  const cleaned = pathname.replace(/^\/+/, '');
  if (cleaned === '') return true;
  // Static assets are served from dist/ (built) or public/ (source).
  return existsSync(resolve('dist', cleaned)) || existsSync(resolve('public', cleaned));
}

const browser = await chromium.launch();
const page = await browser.newPage();

try {
  for (const check of smokeChecks()) {
    console.log(`✓ ${check.label} (${check.path})`);

    await page.goto(new URL(check.path, base).toString(), { waitUntil: 'domcontentloaded' });

    if (check.kind === 'redirect') {
      await page.waitForURL((url) => url.pathname === check.expectsRedirectTo, { timeout: 10_000 });
    }

    await page.waitForSelector('main', { timeout: 10_000 });

    if ((await page.getByText('This page failed to load').count()) > 0) {
      fail(`${check.path}: route chunk failed to load`);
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
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    if (canonical !== expectedCanonical) {
      fail(`${check.path}: canonical "${canonical}" != "${expectedCanonical}"`);
    }

    const robots = await page.locator('meta[name="robots"]').getAttribute('content');
    const expectedRobots = resolved.route.policy.indexable
      ? /index,\s*follow/
      : /noindex,\s*follow/;
    if (!robots || !expectedRobots.test(robots)) {
      fail(`${check.path}: robots "${robots}" != indexable=${resolved.route.policy.indexable}`);
    }

    const hrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]'))
        .map((anchor) => anchor.getAttribute('href'))
        .filter((href): href is string => Boolean(href)),
    );

    const seen = new Set<string>();
    for (const href of hrefs) {
      if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;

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

      if (isManagedOrAsset(url.pathname)) continue;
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
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} link/metadata check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log(
    '\nLink/metadata check OK: every smoke route, canonical, robots tag, and internal link is inventory-driven.',
  );
}
