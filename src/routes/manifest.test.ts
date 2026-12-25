import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SITE_ORIGIN,
  catchAllRedirect,
  canonicalPathFor,
  isPage,
  isRedirect,
  resolveRouteEntry,
  robotsMetaFor,
  routes,
  type RouteEntry,
  type SupportedLocale,
} from './manifest';
import { dynamicFixtures } from './fixtures';
import {
  a11yChecks,
  buildRobotsTxt,
  buildSitemapXml,
  lighthouseChecks,
  robotsDisallowPaths,
  sitemapEntries,
  smokeChecks,
} from './selectors';
import { routerRoutes } from './routerData';
import { localizationConsistency, validateRouteManifest } from './validate';

function readSource(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

function localizedRoute(
  id: string,
  path: string,
  locales: readonly SupportedLocale[],
  defaultLocale: SupportedLocale,
): RouteEntry {
  return {
    id,
    path,
    name: id,
    description: 'Synthetic localization fixture.',
    kind: 'static',
    loadId: 'send',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: false,
      includeInSmoke: false,
      includeInA11y: false,
      includeInLighthouse: false,
      localization: { mode: 'url-prefix', locales, defaultLocale },
    },
  };
}

function withPolicy(id: string, patch: Partial<RouteEntry['policy']>): RouteEntry[] {
  return routes.map((route) =>
    route.id === id ? ({ ...route, policy: { ...route.policy, ...patch } } as RouteEntry) : route,
  );
}

describe('route inventory policies', () => {
  it('gives every route an explicit, coherent policy', () => {
    expect(routes.length).toBeGreaterThan(0);

    for (const route of routes) {
      expect(route.policy, route.id).toBeDefined();
      expect(typeof route.policy.indexable, route.id).toBe('boolean');
      expect(typeof route.policy.includeInSitemap, route.id).toBe('boolean');
      expect(typeof route.policy.includeInSmoke, route.id).toBe('boolean');
      expect(typeof route.policy.includeInA11y, route.id).toBe('boolean');
      expect(typeof route.policy.includeInLighthouse, route.id).toBe('boolean');
      expect(route.policy.robots).toBe(route.policy.indexable ? 'index,follow' : 'noindex,follow');
      expect(route.policy.localization, route.id).toBeDefined();
    }

    expect(validateRouteManifest()).toEqual([]);
  });

  it('rejects a new route that lacks a policy', () => {
    const missingPolicy = [
      ...routes,
      {
        id: '__missing_policy__',
        path: '/__missing-policy__',
        name: 'Missing policy',
        description: 'Self-test.',
        kind: 'static',
        loadId: 'send',
      } as unknown as RouteEntry,
    ];

    expect(validateRouteManifest(missingPolicy).join('\n')).toMatch(/no policy/);
  });

  it('rejects duplicate ids, paths, and conflicting canonicals', () => {
    const duplicateId = [...routes, { ...routes[0], path: '/__duplicate-id__' }];
    expect(validateRouteManifest(duplicateId).join('\n')).toMatch(/Duplicate route id/);

    const duplicatePath = [...routes, { ...routes[0], id: '__duplicate_path__' }];
    expect(validateRouteManifest(duplicatePath).join('\n')).toMatch(/Duplicate route path/);

    const conflictingCanonical = withPolicy('send', { canonicalPath: '/receive' });
    expect(validateRouteManifest(conflictingCanonical).join('\n')).toMatch(/canonicalizes to/);
  });

  it('rejects dynamic routes without both fixture kinds or with overlapping fixtures', () => {
    const isNameProfile = (route: RouteEntry): route is Extract<RouteEntry, { kind: 'dynamic' }> =>
      route.kind === 'dynamic' && route.id === 'nameProfile';

    const noValid = routes.map((route) =>
      isNameProfile(route) ? { ...route, validFixtures: [] } : route,
    ) as RouteEntry[];
    expect(validateRouteManifest(noValid).join('\n')).toMatch(/no valid dynamic fixtures/);

    const noInvalid = routes.map((route) =>
      isNameProfile(route) ? { ...route, invalidFixtures: [] } : route,
    ) as RouteEntry[];
    expect(validateRouteManifest(noInvalid).join('\n')).toMatch(/no invalid dynamic fixtures/);

    const overlapping = routes.map((route) =>
      isNameProfile(route)
        ? {
            ...route,
            invalidFixtures: [
              ...route.invalidFixtures,
              { path: '/n/alice', label: 'accidental overlap' },
            ],
          }
        : route,
    ) as RouteEntry[];
    expect(validateRouteManifest(overlapping).join('\n')).toMatch(/both valid and invalid/);
  });

  it('keeps URL-prefixed localized routes on one consistent locale policy', () => {
    for (const route of routes) {
      expect(route.policy.localization.mode).toBe('browser-language');
    }
    expect(localizationConsistency(routes)).toEqual([]);

    const consistent = [
      localizedRoute('en-a', '/en/a', ['en', 'es'], 'en'),
      localizedRoute('es-a', '/es/a', ['en', 'es'], 'en'),
    ];
    expect(localizationConsistency(consistent)).toEqual([]);

    const inconsistent = [
      localizedRoute('en-a', '/en/a', ['en', 'es'], 'en'),
      localizedRoute('es-a', '/es/a', ['en'], 'en'),
    ];
    expect(localizationConsistency(inconsistent).length).toBeGreaterThan(0);
  });
});

describe('dynamic route fixtures', () => {
  it('declares valid and invalid fixtures for every dynamic route', () => {
    const profile = routes.find((route) => route.id === 'nameProfile');
    expect(profile?.kind).toBe('dynamic');
    if (profile?.kind !== 'dynamic') throw new Error('nameProfile must be dynamic');

    expect(profile.validFixtures.map((fixture) => fixture.path)).toEqual([
      '/n/alice',
      '/n/hiro.wraith',
    ]);
    expect(profile.invalidFixtures.map((fixture) => fixture.path)).toEqual([
      '/n/',
      '/n/alice/extra',
    ]);
    expect(
      dynamicFixtures.filter((fixture) => fixture.routeId === 'nameProfile' && fixture.valid),
    ).toHaveLength(2);
    expect(
      dynamicFixtures.filter((fixture) => fixture.routeId === 'nameProfile' && !fixture.valid),
    ).toHaveLength(2);
  });

  it('resolves valid dynamic fixtures and rejects invalid ones', () => {
    const profile = routes.find((route) => route.id === 'nameProfile');
    if (profile?.kind !== 'dynamic') throw new Error('nameProfile must be dynamic');

    for (const fixture of profile.validFixtures) {
      const resolved = resolveRouteEntry(fixture.path);
      if (!resolved || resolved.route.id !== 'nameProfile') {
        throw new Error(`${fixture.path} did not resolve to nameProfile`);
      }
      expect(resolved.params.name, fixture.path).toBeTruthy();
      for (const [name, rule] of Object.entries(profile.params)) {
        expect(rule.pattern.test(resolved.params[name]), `${fixture.path} :${name}`).toBe(true);
      }
      const canonical = canonicalPathFor(resolved.route, resolved.params);
      expect(canonical).toBe(fixture.path);
      expect(canonical).not.toContain(':');
    }

    for (const fixture of profile.invalidFixtures) {
      expect(resolveRouteEntry(fixture.path)?.route.id, fixture.path).toBe('catchAll');
    }
  });
});

describe('redirect-only routes', () => {
  it('are not pages and are excluded from page-only inventories', () => {
    const redirect = catchAllRedirect();
    expect(isRedirect(redirect)).toBe(true);
    expect(isPage(redirect)).toBe(false);
    expect(redirect.redirectTo).toBe('/send');
    expect(canonicalPathFor(redirect)).toBe('/send');

    expect(
      smokeChecks().some((check) => check.kind === 'redirect' && check.routeId === 'catchAll'),
    ).toBe(true);
    expect(a11yChecks().every((check) => check.kind === 'page')).toBe(true);
    expect(lighthouseChecks().every((check) => check.kind === 'page')).toBe(true);
    expect(sitemapEntries().some((entry) => entry.path === '/definitely-not-a-route')).toBe(false);
    expect(robotsDisallowPaths()).not.toContain('*');
    expect(validateRouteManifest()).toEqual([]);
  });
});

describe('sitemap eligibility', () => {
  it('contains only eligible canonical, indexable pages', () => {
    const entries = sitemapEntries();
    const paths = entries.map((entry) => entry.path);

    expect([...paths].sort()).toEqual(
      [
        '/activity',
        '/names',
        '/names/auctions',
        '/portfolio',
        '/privacy',
        '/receive',
        '/send',
        '/stellar/split',
        '/vault',
      ].sort(),
    );

    for (const entry of entries) {
      expect(entry.path).not.toContain(':');
      const resolved = resolveRouteEntry(entry.path);
      expect(resolved, entry.path).toBeDefined();
      expect(isPage(resolved!.route), entry.path).toBe(true);
      expect(resolved!.route.policy.indexable, entry.path).toBe(true);
      expect(resolved!.route.policy.includeInSitemap, entry.path).toBe(true);
    }

    expect(new Set(paths).size).toBe(paths.length);
    for (const excluded of [
      '/pay',
      '/history',
      '/debug',
      '/notifications',
      '/schedule',
      '/n/alice',
    ]) {
      expect(paths).not.toContain(excluded);
    }

    const xml = buildSitemapXml();
    expect(xml).toContain('https://demo.usewraith.xyz/send');
    expect(xml).not.toContain('/pay');
    expect(xml).not.toContain('/n/alice');
    expect(xml.trim().startsWith('<?xml')).toBe(true);
    expect(xml.trim().endsWith('</urlset>')).toBe(true);
  });

  it('rejects duplicate sitemap paths from the selector', () => {
    const duplicate = [
      ...routes,
      {
        ...routes.find((route) => route.id === 'send')!,
        id: '__duplicate_sitemap__',
        policy: {
          ...routes.find((route) => route.id === 'send')!.policy,
          includeInSitemap: true,
        },
      },
    ] as unknown as RouteEntry[];

    expect(() => sitemapEntries(duplicate)).toThrow(/Duplicate sitemap path/);
  });
});

describe('robots policy', () => {
  it('gives every non-indexable page the noindex policy and disallows concrete paths', () => {
    const nonIndexable = routes.filter((route) => !route.policy.indexable);
    expect(nonIndexable.map((route) => route.id).sort()).toEqual([
      'catchAll',
      'debug',
      'history',
      'notifications',
      'pay',
      'schedule',
    ]);

    for (const route of nonIndexable) {
      expect(route.policy.robots).toBe('noindex,follow');
      expect(robotsMetaFor(route.policy.indexable)).toBe('noindex, follow');
    }

    const disallows = robotsDisallowPaths();
    for (const route of nonIndexable) {
      if (route.kind === 'redirect' && route.path === '*') continue;
      expect(disallows, route.path).toContain(route.path);
    }

    const robots = buildRobotsTxt();
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Disallow: /debug');
    expect(robots).toContain('Disallow: /pay');
    expect(robots).toContain('Disallow: /history');
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);

    for (const route of routes.filter(
      (route) => route.policy.indexable && route.kind === 'static',
    )) {
      expect(robots).not.toContain(`Disallow: ${route.path}\n`);
    }
  });
});

describe('check selections derive from the inventory', () => {
  it('smoke, accessibility, and Lighthouse tracks the supplied policies', () => {
    expect(smokeChecks()).toEqual(smokeChecks(routes, dynamicFixtures));
    expect(a11yChecks()).toEqual(a11yChecks(routes, dynamicFixtures));
    expect(lighthouseChecks()).toEqual(lighthouseChecks(routes, dynamicFixtures));

    const narrowed = withPolicy('debug', {
      includeInSmoke: false,
      includeInA11y: false,
      includeInLighthouse: false,
    });
    const narrowedPaths = new Set(
      smokeChecks(narrowed, dynamicFixtures).map((check) => check.path),
    );
    expect(narrowedPaths.has('/debug')).toBe(false);
    expect(a11yChecks(narrowed, dynamicFixtures).some((check) => check.path === '/debug')).toBe(
      false,
    );
    expect(
      lighthouseChecks(narrowed, dynamicFixtures).some((check) => check.path === '/debug'),
    ).toBe(false);

    const payWithoutSmoke = withPolicy('pay', { includeInSmoke: false });
    expect(
      smokeChecks(payWithoutSmoke, dynamicFixtures).some((check) => check.path === '/pay'),
    ).toBe(false);
    // /pay remains an accessibility page even when smoke is narrowed.
    expect(
      a11yChecks(payWithoutSmoke, dynamicFixtures).some((check) => check.path === '/pay'),
    ).toBe(true);

    const lighthouseBroad = withPolicy('notifications', { includeInLighthouse: true });
    expect(
      lighthouseChecks(lighthouseBroad, dynamicFixtures).some(
        (check) => check.path === '/notifications',
      ),
    ).toBe(true);
  });

  it('canonical selection follows each route policy', () => {
    const pay = routes.find((route) => route.id === 'pay');
    expect(pay && canonicalPathFor(pay)).toBe('/send');

    const recanonicalized = withPolicy('pay', { canonicalPath: '/activity' });
    const recanonicalizedPay = recanonicalized.find((route) => route.id === 'pay');
    expect(recanonicalizedPay && canonicalPathFor(recanonicalizedPay)).toBe('/activity');

    const profile = routes.find((route) => route.id === 'nameProfile');
    if (profile?.kind !== 'dynamic') throw new Error('nameProfile must be dynamic');
    const resolved = resolveRouteEntry('/n/hiro.wraith');
    expect(resolved?.route.id).toBe('nameProfile');
    expect(canonicalPathFor(resolved!.route, resolved!.params)).toBe('/n/hiro.wraith');
  });
});

describe('router coverage', () => {
  it('derives the router from the manifest and has no independent route list', () => {
    expect(routerRoutes().map((route) => route.path)).toEqual(routes.map((route) => route.path));

    const withExtra = routerRoutes([
      ...routes,
      {
        id: '__extra__',
        path: '/__extra__',
        name: 'Extra',
        description: 'Self-test.',
        kind: 'static',
        loadId: 'send',
        policy: routes[0].policy,
      },
    ]);
    expect(withExtra.map((route) => route.path)).toEqual([
      ...routes.map((route) => route.path),
      '/__extra__',
    ]);
    expect(routerRoutes().some((route) => route.path === '/not-a-route')).toBe(false);

    const appSource = readSource('../App.tsx');
    expect(appSource).toContain('<AppRoutes');
    expect(appSource).not.toMatch(/<Route\s+path=/);
    expect(appSource).not.toContain('<Routes>');

    const routerSource = readSource('./router.tsx');
    expect(routerSource).toContain('routerRoutes()');
    expect(routerSource).not.toMatch(/path=["'`][^"'`]*\//);

    const routerDataSource = readSource('./routerData.ts');
    expect(routerDataSource).toContain("from './manifest'");
    expect(routerDataSource).toMatch(/\.map\(/);
  });
});
