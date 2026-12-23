import {
  CATCH_ALL_FIXTURE_PATH,
  SITE_ORIGIN,
  catchAllRedirect,
  isPage,
  isRedirect,
  resolveRouteEntry,
  routes as defaultRoutes,
  type PageRoute,
  type RouteEntry,
  type RoutePolicy,
} from './manifest';
import { dynamicFixtures as defaultFixtures } from './fixtures';
import type { DynamicFixtureCase } from './fixtures';

export interface RouteCheck {
  routeId: string;
  path: string;
  kind: 'page' | 'redirect';
  /** Set for redirect checks: the path the browser must land on. */
  expectsRedirectTo?: string;
  indexable: boolean;
  label: string;
}

export interface SitemapEntry {
  path: string;
}

function concretePath(route: PageRoute, fixtures: readonly DynamicFixtureCase[]): string {
  if (route.kind === 'static') return route.path;

  const valid = fixtures.find((fixture) => fixture.routeId === route.id && fixture.valid);
  if (!valid) {
    throw new Error(`Route "${route.id}" is selected for a check but has no valid fixture.`);
  }
  return valid.path;
}

/** Every concrete navigation case derived from the inventory. */
export function routeChecks(
  routeList: readonly RouteEntry[] = defaultRoutes,
  fixtures: readonly DynamicFixtureCase[] = defaultFixtures,
): RouteCheck[] {
  const checks: RouteCheck[] = [];

  for (const route of routeList) {
    if (!route.policy) {
      throw new Error(`Route "${route.id}" has no policy.`);
    }

    if (isRedirect(route)) {
      checks.push({
        routeId: route.id,
        // The wildcard cannot be navigated to directly; use a clearly
        // unknown path so the smoke/a11y harnesses exercise the same fallback.
        path: route.path === '*' ? CATCH_ALL_FIXTURE_PATH : route.path,
        kind: 'redirect',
        expectsRedirectTo: route.redirectTo,
        indexable: route.policy.indexable,
        label: `${route.name} (redirect)`,
      });
      continue;
    }

    if (route.kind === 'dynamic' || route.kind === 'localized') {
      const routeFixtures = fixtures.filter((fixture) => fixture.routeId === route.id);
      if (routeFixtures.length === 0) {
        throw new Error(`Dynamic route "${route.id}" has no fixtures in the inventory.`);
      }
      for (const fixture of routeFixtures) {
        checks.push({
          routeId: route.id,
          path: fixture.path,
          kind: fixture.valid ? 'page' : 'redirect',
          expectsRedirectTo: fixture.valid ? undefined : catchAllRedirect().redirectTo,
          indexable: route.policy.indexable,
          label: `${route.name} — ${fixture.label}`,
        });
      }
      continue;
    }

    checks.push({
      routeId: route.id,
      path: concretePath(route, fixtures),
      kind: 'page',
      indexable: route.policy.indexable,
      label: route.name,
    });
  }

  return checks;
}

function checkIncludes(check: RouteCheck, routeList: readonly RouteEntry[]): boolean {
  const route = routeList.find((entry) => entry.id === check.routeId);
  return route ? route.policy.includeInSmoke : false;
}

/** Smoke runs every page plus every redirect/invalid-dynamic case. */
export function smokeChecks(
  routeList: readonly RouteEntry[] = defaultRoutes,
  fixtures: readonly DynamicFixtureCase[] = defaultFixtures,
): RouteCheck[] {
  return routeChecks(routeList, fixtures).filter((check) => checkIncludes(check, routeList));
}

/** Axe only audits rendered pages; redirect-only and invalid cases are skipped. */
export function a11yChecks(
  routeList: readonly RouteEntry[] = defaultRoutes,
  fixtures: readonly DynamicFixtureCase[] = defaultFixtures,
): RouteCheck[] {
  return routeChecks(routeList, fixtures).filter((check) => {
    if (check.kind !== 'page') return false;
    const route = routeList.find((entry) => entry.id === check.routeId);
    return route ? route.policy.includeInA11y : false;
  });
}

/** Lighthouse runs on indexable pages that opted in, using concrete URLs. */
export function lighthouseChecks(
  routeList: readonly RouteEntry[] = defaultRoutes,
  fixtures: readonly DynamicFixtureCase[] = defaultFixtures,
): RouteCheck[] {
  const checks: RouteCheck[] = [];

  for (const route of routeList) {
    if (!isPage(route) || !route.policy.includeInLighthouse) continue;
    checks.push({
      routeId: route.id,
      path: concretePath(route, fixtures),
      kind: 'page',
      indexable: route.policy.indexable,
      label: route.name,
    });
  }

  return checks;
}

/**
 * Static, indexable, sitemap-enabled pages plus any concrete dynamic/localized
 * paths declared through policy.sitemapPaths. Redirect-only paths never appear.
 */
export function sitemapEntries(routeList: readonly RouteEntry[] = defaultRoutes): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  const seen = new Set<string>();

  for (const route of routeList as readonly (RouteEntry & { policy?: RoutePolicy })[]) {
    if (!route.policy) continue;
    if (!isPage(route)) continue;
    if (!route.policy.indexable || !route.policy.includeInSitemap) continue;

    if (route.kind === 'static') {
      if (seen.has(route.path)) {
        throw new Error(`Duplicate sitemap path "${route.path}".`);
      }
      seen.add(route.path);
      entries.push({ path: route.path });
      continue;
    }

    const paths = route.policy.sitemapPaths ?? [];
    if (paths.length === 0) {
      throw new Error(
        `Dynamic route "${route.id}" opts into the sitemap but declares no concrete sitemapPaths.`,
      );
    }
    for (const path of paths) {
      const resolved = resolveRouteEntry(path, routeList);
      if (resolved?.route.id !== route.id) {
        throw new Error(
          `sitemapPaths entry "${path}" does not belong to dynamic route "${route.id}".`,
        );
      }
      if (seen.has(path)) throw new Error(`Duplicate sitemap path "${path}".`);
      seen.add(path);
      entries.push({ path });
    }
  }

  return entries;
}

/** Concrete paths that must not be crawled/indexed. Redirect-only wildcards are omitted. */
export function robotsDisallowPaths(routeList: readonly RouteEntry[] = defaultRoutes): string[] {
  const paths = new Set<string>();

  for (const route of routeList as readonly (RouteEntry & { policy?: RoutePolicy })[]) {
    if (!route.policy) continue;

    if (isRedirect(route)) {
      // A wildcard cannot be expressed in robots.txt; explicit redirects use
      // their concrete path.
      if (route.path !== '*') paths.add(route.path);
      continue;
    }

    if (route.policy.indexable) continue;
    if (route.kind === 'static') {
      paths.add(route.path);
      continue;
    }
    // Unbounded dynamic non-indexable routes cannot be enumerated in robots.txt;
    // their meta robots noindex is the enforcement mechanism. Concrete paths
    // declared for sitemap purposes are still disallowed explicitly.
    for (const path of route.policy.sitemapPaths ?? []) paths.add(path);
  }

  return [...paths].sort();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(
  origin: string = SITE_ORIGIN,
  routeList: readonly RouteEntry[] = defaultRoutes,
): string {
  const body = sitemapEntries(routeList)
    .map(({ path }) => `  <url><loc>${escapeXml(new URL(path, origin).toString())}</loc></url>`)
    .join('\n');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/urlset/0.9">\n' +
    `${body}\n` +
    '</urlset>\n'
  );
}

export function buildRobotsTxt(
  origin: string = SITE_ORIGIN,
  routeList: readonly RouteEntry[] = defaultRoutes,
): string {
  const lines = ['User-agent: *', '', 'Allow: /', ''];

  for (const path of robotsDisallowPaths(routeList)) lines.push(`Disallow: ${path}`);

  lines.push('', `Sitemap: ${new URL('/sitemap.xml', origin).toString()}`);

  return `${lines.join('\n')}\n`;
}
