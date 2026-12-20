import {
  CATCH_ALL_FIXTURE_PATH,
  SITE_ORIGIN,
  catchAllRedirect,
  isPage,
  isRedirect,
  resolveRouteEntry,
  routes,
  type PageRoute,
  type Route,
} from './manifest';
import { dynamicFixtures } from './fixtures';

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

function buildPath(route: PageRoute, params: Record<string, string>): string {
  return route.path.replace(/:[^/]+/g, (_match, key: string) =>
    encodeURIComponent(params[key] ?? ''),
  );
}

function routeById(id: string): Route | undefined {
  return routes.find((route) => route.id === id);
}

/** Every concrete navigation case derived from the inventory. */
export function routeChecks(): RouteCheck[] {
  const checks: RouteCheck[] = [];

  for (const route of routes) {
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

    if (route.kind === 'dynamic') {
      const fixtures = dynamicFixtures.filter((fixture) => fixture.routeId === route.id);
      if (fixtures.length === 0) {
        throw new Error(`Dynamic route "${route.id}" has no fixtures in fixtures.ts.`);
      }
      for (const fixture of fixtures) {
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
      path: route.path,
      kind: 'page',
      indexable: route.policy.indexable,
      label: route.name,
    });
  }

  return checks;
}

function checkIncludes(check: RouteCheck): boolean {
  const route = routeById(check.routeId);
  return route ? route.policy.includeInSmoke : false;
}

/** Smoke runs every page plus every redirect/invalid-dynamic case. */
export function smokeChecks(): RouteCheck[] {
  return routeChecks().filter(checkIncludes);
}

/** Axe only audits rendered pages; redirect-only and invalid cases are skipped. */
export function a11yChecks(): RouteCheck[] {
  return smokeChecks().filter((check) => {
    if (check.kind !== 'page') return false;
    const route = routeById(check.routeId);
    return route ? route.policy.includeInA11y : false;
  });
}

function concretePath(route: PageRoute): string {
  if (route.kind === 'static') return route.path;

  const validFixture = dynamicFixtures.find(
    (fixture) => fixture.routeId === route.id && fixture.valid,
  );
  if (!validFixture) {
    throw new Error(
      `Dynamic route "${route.id}" is selected for a check but has no valid fixture.`,
    );
  }
  return validFixture.path;
}

/** Lighthouse runs on indexable pages that opted in, using concrete URLs. */
export function lighthouseChecks(): RouteCheck[] {
  const checks: RouteCheck[] = [];

  for (const route of routes) {
    if (!isPage(route) || !route.policy.includeInLighthouse) continue;
    checks.push({
      routeId: route.id,
      path: concretePath(route),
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
export function sitemapEntries(): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  const seen = new Set<string>();

  for (const route of routes) {
    if (!isPage(route)) continue;
    if (!route.policy.indexable || !route.policy.includeInSitemap) continue;

    if (route.kind === 'static') {
      if (!seen.has(route.path)) {
        seen.add(route.path);
        entries.push({ path: route.path });
      }
      continue;
    }

    for (const path of route.policy.sitemapPaths ?? []) {
      const resolved = resolveRouteEntry(path);
      if (resolved?.route.id !== route.id) {
        throw new Error(
          `sitemapPaths entry "${path}" does not belong to dynamic route "${route.id}".`,
        );
      }
      if (!seen.has(path)) {
        seen.add(path);
        entries.push({ path });
      }
    }
  }

  return entries;
}

/** Concrete paths that must not be crawled/indexed. Redirect-only wildcards are omitted. */
export function robotsDisallowPaths(): string[] {
  const paths = new Set<string>();

  for (const route of routes) {
    if (isRedirect(route)) {
      // A wildcard cannot be expressed in robots.txt; explicit redirects use
      // their concrete path.
      if (route.path !== '*') paths.add(route.path);
      continue;
    }

    if (route.policy.indexable) continue;
    if (route.kind === 'static') paths.add(route.path);
    // Unbounded dynamic non-indexable routes cannot be enumerated in robots.txt.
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

export function buildSitemapXml(origin: string = SITE_ORIGIN): string {
  const body = sitemapEntries()
    .map(({ path }) => `  <url><loc>${escapeXml(new URL(path, origin).toString())}</loc></url>`)
    .join('\n');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/urlset/0.9">\n' +
    `${body}\n` +
    '</urlset>\n'
  );
}

export function buildRobotsTxt(origin: string = SITE_ORIGIN): string {
  const lines = ['User-agent: *', '', 'Allow: /', ''];

  for (const path of robotsDisallowPaths()) lines.push(`Disallow: ${path}`);

  lines.push('', `Sitemap: ${new URL('/sitemap.xml', origin).toString()}`);

  return `${lines.join('\n')}\n`;
}
