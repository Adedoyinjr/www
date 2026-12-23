import {
  LOADER_IDS,
  SUPPORTED_LOCALES,
  canonicalPathFor,
  isPage,
  isRedirect,
  resolveRouteEntry,
  routes,
  type LocalizationPolicy,
  type RouteEntry,
  type RoutePolicy,
} from './manifest';
import { flattenDynamicFixtures, type DynamicFixtureCase } from './fixtures';
import { robotsDisallowPaths, sitemapEntries } from './selectors';

/**
 * Validates the route inventory as data, so the same rules run in CI
 * (scripts/verify-routes.ts) and in unit tests without needing a browser.
 * Returns human-readable problems; an empty array means the inventory is
 * internally consistent and every route has an explicit, coherent policy.
 */
export function validateRouteManifest(
  routeList: readonly RouteEntry[] = routes,
  fixtures?: readonly DynamicFixtureCase[],
): string[] {
  const errors: string[] = [];
  const effectiveFixtures = fixtures ?? flattenDynamicFixtures(routeList);

  const routeById = new Map<string, RouteEntry>();
  const routeByPath = new Map<string, RouteEntry>();
  for (const route of routeList) {
    if (routeById.has(route.id)) errors.push(`Duplicate route id "${route.id}".`);
    if (routeByPath.has(route.path)) errors.push(`Duplicate route path "${route.path}".`);
    routeById.set(route.id, route);
    routeByPath.set(route.path, route);
  }

  // The flattened fixture view must not drift from the declarations on the
  // dynamic routes. When callers pass their own fixture list (typically a
  // mutated copy of the inventory), that list is treated as authoritative.
  if (fixtures) {
    const key = (fixture: DynamicFixtureCase) =>
      `${fixture.routeId}|${fixture.path}|${fixture.valid}`;
    const expected = new Set(flattenDynamicFixtures(routeList).map(key));
    const actual = new Set(fixtures.map(key));
    for (const entry of expected) {
      if (!actual.has(entry))
        errors.push(`Dynamic fixture is missing from the fixture list: ${entry}.`);
    }
    for (const entry of actual) {
      if (!expected.has(entry))
        errors.push(`Dynamic fixture is not declared on a route: ${entry}.`);
    }
  }

  for (const route of routeList) {
    const policy = (route as RouteEntry & { policy?: RoutePolicy }).policy;
    if (!policy) {
      errors.push(`Route "${route.id}" has no policy.`);
      continue;
    }

    const label = `${route.id} (${route.path})`;
    for (const key of [
      'indexable',
      'includeInSitemap',
      'includeInSmoke',
      'includeInA11y',
      'includeInLighthouse',
    ] as const) {
      if (typeof policy[key] !== 'boolean') {
        errors.push(`${label} policy.${key} must be a boolean.`);
      }
    }

    if (policy.robots !== (policy.indexable ? 'index,follow' : 'noindex,follow')) {
      errors.push(
        `${label} robots "${policy.robots}" does not match indexable=${policy.indexable}.`,
      );
    }

    const localization = policy.localization;
    if (!localization) {
      errors.push(`${label} is missing a localization policy.`);
    } else if (localization.mode === 'url-prefix') {
      if (localization.locales.length === 0) {
        errors.push(`${label} url-prefix localization declares no locales.`);
      }
      for (const locale of localization.locales) {
        if (!SUPPORTED_LOCALES.includes(locale)) {
          errors.push(`${label} uses unsupported locale "${locale}".`);
        }
      }
      if (!localization.locales.includes(localization.defaultLocale)) {
        errors.push(`${label} defaultLocale is not included in its locales.`);
      }
      const localePrefix = localization.locales.some(
        (locale) => route.path === `/${locale}` || route.path.startsWith(`/${locale}/`),
      );
      if (!localePrefix) {
        errors.push(
          `${label} uses url-prefix localization but its path does not start with a supported locale.`,
        );
      }
    }

    if (isRedirect(route)) {
      if (!route.redirectTo.startsWith('/') || route.redirectTo === '/') {
        errors.push(`${label} redirect target must be a concrete app path.`);
      }
      if (route.redirectTo === route.path && route.path !== '*') {
        errors.push(`${label} redirects to itself.`);
      }
      if (
        policy.indexable ||
        policy.includeInSitemap ||
        policy.includeInA11y ||
        policy.includeInLighthouse
      ) {
        errors.push(
          `${label} is redirect-only and must not be indexable, sitemap-listed,` +
            ' auditable by axe, or run through Lighthouse.',
        );
      }
      if (policy.canonicalPath !== route.redirectTo) {
        errors.push(`${label} canonicalPath must equal its redirect destination.`);
      }
      const target = resolveRouteEntry(route.redirectTo, routeList);
      if (!target || !isPage(target.route)) {
        errors.push(`${label} redirect target "${route.redirectTo}" is not a page.`);
      } else if (target.route.kind !== 'static') {
        errors.push(
          `${label} redirect target "${route.redirectTo}" must be a static route (dynamic targets need parameter handling).`,
        );
      }
      continue;
    }

    // Pages must have a loader from the router's loader registry.
    if (!route.loadId || !LOADER_IDS.includes(route.loadId)) {
      errors.push(`${label} does not use a known loader id.`);
    }

    if (route.kind === 'static' && route.path.includes(':')) {
      errors.push(`${label} is static but contains a dynamic parameter.`);
    }

    if (route.kind === 'dynamic' || route.kind === 'localized') {
      const paramNames = Object.keys(route.params);
      if (paramNames.length === 0) {
        errors.push(`${label} declares no parameter rules.`);
      }
      const pathParamNames = [...route.path.matchAll(/:([^/]+)/g)].map((match) => match[1]);
      for (const name of pathParamNames) {
        if (!route.params[name]) errors.push(`${label} path parameter ":${name}" has no rule.`);
      }
      for (const name of paramNames) {
        if (!pathParamNames.includes(name)) {
          errors.push(`${label} parameter rule ":${name}" is not present in the path.`);
        }
      }

      if (route.validFixtures.length === 0) {
        errors.push(`${label} has no valid dynamic fixtures.`);
      }
      if (route.invalidFixtures.length === 0) {
        errors.push(`${label} has no invalid dynamic fixtures.`);
      }

      const allFixtures = [...route.validFixtures, ...route.invalidFixtures];
      const fixturePaths = allFixtures.map((fixture) => fixture.path);
      if (new Set(fixturePaths).size !== fixturePaths.length) {
        errors.push(`${label} declares duplicate fixture paths.`);
      }
      const overlap = route.validFixtures.filter((fixture) =>
        route.invalidFixtures.some((invalid) => invalid.path === fixture.path),
      );
      if (overlap.length > 0) {
        errors.push(
          `${label} declares fixtures as both valid and invalid: ${overlap.map((fixture) => fixture.path).join(', ')}.`,
        );
      }

      for (const fixture of route.validFixtures) {
        const resolved = resolveRouteEntry(fixture.path, routeList);
        if (!resolved || resolved.route.id !== route.id) {
          errors.push(`${label} valid fixture "${fixture.path}" does not resolve to this route.`);
          continue;
        }
        for (const [name, rule] of Object.entries(route.params)) {
          const value = resolved.params[name];
          if (value === undefined || !rule.pattern.test(value)) {
            errors.push(`${label} valid fixture "${fixture.path}" violates parameter ":${name}".`);
          }
        }
      }

      for (const fixture of route.invalidFixtures) {
        const resolved = resolveRouteEntry(fixture.path, routeList);
        if (!resolved || resolved.route.id !== 'catchAll') {
          errors.push(
            `${label} invalid fixture "${fixture.path}" must fall through to the catch-all redirect.`,
          );
        }
      }

      for (const fixture of route.validFixtures) {
        const resolved = resolveRouteEntry(fixture.path, routeList);
        if (!resolved) continue;
        const canonical = canonicalPathFor(resolved.route, resolved.params);
        const canonicalResolved = resolveRouteEntry(canonical, routeList);
        if (canonical.includes(':') || !canonicalResolved) {
          errors.push(`${label} canonical for "${fixture.path}" is not concrete.`);
        } else if (canonicalResolved.route.id !== route.id) {
          errors.push(`${label} canonical for "${fixture.path}" resolves to another route.`);
        }
      }
    }

    const sitemapPaths = policy.sitemapPaths ?? [];
    if (route.kind === 'static' && sitemapPaths.length > 0) {
      errors.push(`${label} is static and must not declare sitemapPaths.`);
    }
    for (const path of sitemapPaths) {
      if (path.includes(':')) {
        errors.push(`${label} sitemapPaths entry "${path}" is not concrete.`);
        continue;
      }
      const resolved = resolveRouteEntry(path, routeList);
      if (!resolved || resolved.route.id !== route.id) {
        errors.push(`${label} sitemapPaths entry "${path}" does not belong to this route.`);
      }
    }

    if (policy.includeInSitemap) {
      if (!policy.indexable) {
        errors.push(`${label} cannot be in the sitemap while non-indexable.`);
      }
      if (route.kind === 'dynamic' || route.kind === 'localized') {
        if (sitemapPaths.length === 0) {
          errors.push(`${label} opts into the sitemap without concrete sitemapPaths.`);
        }
      }
    }

    const canonical = policy.canonicalPath;
    if (canonical !== undefined) {
      if (canonical.includes(':')) {
        errors.push(`${label} canonicalPath must be concrete, not a pattern.`);
      } else {
        const canonicalResolved = resolveRouteEntry(canonical, routeList);
        if (!canonicalResolved || !isPage(canonicalResolved.route)) {
          errors.push(`${label} canonical target "${canonical}" is not a page.`);
        } else if (policy.indexable && canonical !== route.path) {
          errors.push(
            `${label} is indexable but canonicalizes to "${canonical}" instead of itself.`,
          );
        } else if (!policy.indexable && canonical !== route.path) {
          if (!canonicalResolved.route.policy.indexable) {
            errors.push(`${label} canonical target "${canonical}" is not indexable.`);
          }
        }
      }
    } else if (route.kind === 'static' && policy.indexable) {
      // Self-canonical static indexable page is the expected default.
    }
  }

  // Cross-route conflicts: sitemap and robots paths must be unique.
  try {
    sitemapEntries(routeList);
  } catch (error) {
    errors.push(`Sitemap conflict: ${(error as Error).message}`);
  }
  const disallowPaths = robotsDisallowPaths(routeList);
  if (new Set(disallowPaths).size !== disallowPaths.length) {
    errors.push('Robots disallow list contains duplicate paths.');
  }

  // All URL-prefixed localized routes must share one locale policy.
  errors.push(...localizationConsistency(routeList));

  return errors;
}

export function localizationConsistency(routeList: readonly RouteEntry[]): string[] {
  const errors: string[] = [];
  const urlPrefixRoutes: Array<{
    route: RouteEntry;
    localization: Extract<RoutePolicy['localization'], { mode: 'url-prefix' }>;
  }> = [];

  for (const route of routeList) {
    const localization = route.policy?.localization;
    if (localization?.mode !== 'url-prefix') continue;
    urlPrefixRoutes.push({ route, localization });
  }

  for (const { route, localization } of urlPrefixRoutes) {
    const label = `${route.id} (${route.path})`;
    if (localization.locales.length === 0) {
      errors.push(`${label} url-prefix localization declares no locales.`);
    }
    for (const locale of localization.locales) {
      if (!SUPPORTED_LOCALES.includes(locale)) {
        errors.push(`${label} uses unsupported locale "${locale}".`);
      }
    }
    if (!localization.locales.includes(localization.defaultLocale)) {
      errors.push(`${label} defaultLocale is not included in its locales.`);
    }
    const localePrefix = localization.locales.some(
      (locale) => route.path === `/${locale}` || route.path.startsWith(`/${locale}/`),
    );
    if (!localePrefix) {
      errors.push(
        `${label} uses url-prefix localization but its path does not start with a supported locale.`,
      );
    }
  }

  if (urlPrefixRoutes.length > 1) {
    const signatures = new Set(
      urlPrefixRoutes.map(
        ({ localization }) => `${localization.locales.join(',')}|${localization.defaultLocale}`,
      ),
    );
    if (signatures.size > 1) {
      errors.push('URL-prefixed localized routes must share the same locale policy.');
    }
  }

  return errors;
}

export function formatValidationErrors(errors: readonly string[]): string {
  return errors.length === 0
    ? 'Route inventory is valid.'
    : `Route inventory has ${errors.length} problem(s):\n${errors.map((error) => `  - ${error}`).join('\n')}`;
}
