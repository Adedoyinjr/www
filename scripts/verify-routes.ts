import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SITE_ORIGIN,
  canonicalPathFor,
  isPage,
  resolveRouteEntry,
  routes,
} from '../src/routes/manifest';
import { dynamicFixtures } from '../src/routes/fixtures';
import {
  a11yChecks,
  buildRobotsTxt,
  buildSitemapXml,
  lighthouseChecks,
  robotsDisallowPaths,
  smokeChecks,
  sitemapEntries,
} from '../src/routes/selectors';
import { routerRoutes } from '../src/routes/routerData';
import { validateRouteManifest } from '../src/routes/validate';

const failures: string[] = [];

function check(name: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`✓ ${name}`);
    return;
  }
  failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.error(`✗ ${name}${detail ? `: ${detail}` : ''}`);
}

function read(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

function routeForPath(pathname: string) {
  return resolveRouteEntry(pathname)?.route;
}

// --- Inventory shape and policy coherence -----------------------------------
const inventoryErrors = validateRouteManifest();
check(
  'every route has an explicit, coherent policy',
  inventoryErrors.length === 0,
  inventoryErrors.slice(0, 5).join('; '),
);

check(
  'route ids and paths are unique',
  new Set(routes.map((route) => route.id)).size === routes.length &&
    new Set(routes.map((route) => route.path)).size === routes.length,
);

check(
  'dynamic routes declare valid and invalid fixtures',
  routes
    .filter((route) => route.kind === 'dynamic')
    .every((route) => route.validFixtures.length > 0 && route.invalidFixtures.length > 0),
);

check(
  'valid dynamic fixtures resolve to their route',
  dynamicFixtures
    .filter((fixture) => fixture.valid)
    .every((fixture) => resolveRouteEntry(fixture.path)?.route.id === fixture.routeId),
);

check(
  'invalid dynamic fixtures fall through to the catch-all',
  dynamicFixtures
    .filter((fixture) => !fixture.valid)
    .every((fixture) => resolveRouteEntry(fixture.path)?.route.id === 'catchAll'),
);

check(
  'redirect-only entries are not pages',
  routes
    .filter((route) => route.kind === 'redirect')
    .every((route) => !route.policy.indexable && !route.policy.includeInSitemap),
);

// The validator must reject the failures this gate exists to catch. These are
// data-level self-tests so a weakened validator cannot silently pass CI.
const missingPolicy = [
  ...routes,
  {
    id: '__missing_policy__',
    path: '/__missing-policy__',
    name: 'Missing policy',
    description: 'Self-test.',
    kind: 'static',
    loadId: 'send',
  } as unknown as (typeof routes)[number],
];
check(
  'validator rejects a route without a policy',
  validateRouteManifest(missingPolicy).some((error) => error.includes('no policy')),
);

const duplicatePath = [
  ...routes,
  { ...routes[0], id: '__duplicate_path__' },
] as unknown as typeof routes;
check(
  'validator rejects duplicate route paths',
  validateRouteManifest(duplicatePath).some((error) => error.includes('Duplicate route path')),
);

const brokenDynamic = routes.map((route) =>
  route.id === 'nameProfile' ? { ...route, validFixtures: [] } : route,
) as typeof routes;
check(
  'validator rejects dynamic routes without valid fixtures',
  validateRouteManifest(brokenDynamic).some((error) => error.includes('no valid dynamic fixtures')),
);

const conflictingSitemap = routes.map((route) =>
  route.id === 'send'
    ? { ...route, policy: { ...route.policy, canonicalPath: '/receive' } }
    : route,
) as typeof routes;
check(
  'validator rejects an indexable page canonicalizing elsewhere',
  validateRouteManifest(conflictingSitemap).some((error) => error.includes('canonicalizes to')),
);

// --- Selections derive from the inventory -----------------------------------
const smoke = smokeChecks();
const a11y = a11yChecks();
const lighthouse = lighthouseChecks();

check(
  'smoke selection matches includeInSmoke for every route',
  routes.every(
    (route) => smoke.some((check) => check.routeId === route.id) === route.policy.includeInSmoke,
  ),
);

check(
  'accessibility selection matches includeInA11y and contains no redirects',
  routes
    .filter((route) => route.kind !== 'redirect')
    .every(
      (route) =>
        a11y.some((check) => check.routeId === route.id && check.kind === 'page') ===
        route.policy.includeInA11y,
    ) && a11y.every((check) => check.kind === 'page'),
);

check(
  'Lighthouse selection matches includeInLighthouse and contains no redirects',
  routes
    .filter((route) => route.kind !== 'redirect')
    .every(
      (route) =>
        lighthouse.some((check) => check.routeId === route.id) === route.policy.includeInLighthouse,
    ) && lighthouse.every((check) => check.kind === 'page'),
);

check(
  'smoke includes redirect-only and invalid dynamic cases',
  smoke.some((check) => check.kind === 'redirect') &&
    smoke.some((check) => check.routeId === 'nameProfile' && check.path === '/n/'),
);

check(
  'sitemap entries are unique, concrete, and eligible',
  (() => {
    const entries = sitemapEntries();
    return (
      new Set(entries.map((entry) => entry.path)).size === entries.length &&
      entries.every((entry) => {
        if (entry.path.includes(':')) return false;
        const route = routeForPath(entry.path);
        return (
          Boolean(route) &&
          route!.kind !== 'redirect' &&
          route!.policy.indexable &&
          route!.policy.includeInSitemap
        );
      })
    );
  })(),
);

check(
  'sitemap includes every static indexable sitemap page',
  routes
    .filter(
      (route) => route.kind === 'static' && route.policy.indexable && route.policy.includeInSitemap,
    )
    .every((route) => sitemapEntries().some((entry) => entry.path === route.path)),
);

check(
  'sitemap excludes aliases, app-only pages, and unbounded dynamic routes',
  !sitemapEntries().some((entry) =>
    ['/pay', '/history', '/debug', '/notifications', '/schedule', '/n/alice'].includes(entry.path),
  ),
);

check(
  'robots disallow list contains only non-indexable concrete paths',
  (() => {
    const disallows = robotsDisallowPaths();
    return disallows.every((path) => {
      if (path === '*') return false;
      const route = routeForPath(path);
      if (!route) return false;
      if (route.kind === 'redirect') return true;
      return route.kind === 'static' && !route.policy.indexable;
    });
  })(),
);

check(
  'robots disallows every non-indexable static page and explicit redirect',
  routes
    .filter(
      (route) =>
        (route.kind === 'static' && !route.policy.indexable) ||
        (route.kind === 'redirect' && route.path !== '*'),
    )
    .every((route) => robotsDisallowPaths().includes(route.path)),
);

check(
  'robots never disallows an indexable page',
  !robotsDisallowPaths().some((path) => {
    const route = routeForPath(path);
    return route && route.kind !== 'redirect' && route.policy.indexable;
  }),
);

// --- Canonicals -------------------------------------------------------------
check(
  'redirect canonicals equal their destination',
  routes
    .filter((route) => route.kind === 'redirect')
    .every((route) => canonicalPathFor(route) === route.redirectTo),
);

check(
  'static page canonicals are concrete and resolve',
  routes
    .filter((route) => route.kind === 'static')
    .every((route) => {
      const canonical = canonicalPathFor(route);
      return (
        !canonical.includes(':') &&
        routeForPath(canonical) !== undefined &&
        routeForPath(canonical)!.kind !== 'redirect'
      );
    }),
);

check(
  'indexable static pages canonicalize to themselves',
  routes
    .filter((route) => route.kind === 'static' && route.policy.indexable)
    .every((route) => canonicalPathFor(route) === route.path),
);

check(
  'aliases canonicalize to their indexable targets',
  (() => {
    const pay = routes.find((route) => route.id === 'pay');
    const history = routes.find((route) => route.id === 'history');
    return (
      pay?.policy.canonicalPath === '/send' &&
      history?.policy.canonicalPath === '/activity' &&
      routeForPath('/send')?.policy.indexable &&
      routeForPath('/activity')?.policy.indexable
    );
  })(),
);

check(
  'dynamic valid-fixture canonicals are concrete and stable',
  dynamicFixtures
    .filter((fixture) => fixture.valid)
    .every((fixture) => {
      const resolved = resolveRouteEntry(fixture.path);
      if (!resolved) return false;
      const canonical = canonicalPathFor(resolved.route, resolved.params);
      return (
        !canonical.includes(':') && resolveRouteEntry(canonical)?.route.id === resolved.route.id
      );
    }),
);

// --- Router / app / consumer integration ------------------------------------
const appSource = read('src/App.tsx');
check(
  'App renders the inventory-driven router without inline routes',
  appSource.includes('<AppRoutes') &&
    !appSource.includes('<Routes') &&
    !/<Route\s+path=/.test(appSource),
);

const routerSource = read('src/routes/router.tsx');
check(
  'router consumes the generated route table',
  routerSource.includes('routerRoutes()') && !/path=["'`][^"'`]*\//.test(routerSource),
);

const routerDataSource = read('src/routes/routerData.ts');
check(
  'router data is generated from the manifest',
  routerDataSource.includes("from './manifest'") && /\.map\(/.test(routerDataSource),
);

const selectorsSource = read('src/routes/selectors.ts');
check(
  'selectors consume the inventory and keep no private route array',
  selectorsSource.includes("from './manifest'") && !/const\s+routes\s*=\s*\[/.test(selectorsSource),
);

for (const file of [
  'scripts/sitemap.ts',
  'scripts/robots.ts',
  'scripts/check-links.ts',
  'scripts/lighthouse.config.ts',
  'tests/routes.spec.ts',
  'tests/a11y/routes.spec.ts',
]) {
  check(`${file} exists`, existsSync(file));
  if (!existsSync(file)) continue;
  const source = read(file);
  check(
    `${file} consumes the route inventory`,
    /from '\.\.?\/.*\/(manifest|selectors)'/.test(source),
    'expected an import from the inventory',
  );
  check(`${file} has no private route array`, !/const\s+routes\s*=\s*\[/.test(source));
}

check(
  'router table matches the manifest paths',
  JSON.stringify(routerRoutes().map((route) => route.path)) ===
    JSON.stringify(routes.map((route) => route.path)),
);

check(
  'router entries are complete',
  routerRoutes().every((route) =>
    'redirectTo' in route ? route.redirectTo.length > 1 : Boolean(route.loadId),
  ),
);

// A route added to the router without the inventory must be visible as a
// drift: the generated table is the manifest, and App/router sources may not
// declare paths independently.
check(
  'adding a route to the manifest extends the router',
  routerRoutes([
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
  ]).some((route) => route.path === '/__extra__'),
);

// --- Generated artifacts ----------------------------------------------------
const lighthouseConfigPath = 'lighthouserc.generated.json';
check('lighthouse config is generated', existsSync(lighthouseConfigPath));
if (existsSync(lighthouseConfigPath)) {
  const config = JSON.parse(read(lighthouseConfigPath)) as {
    ci?: { collect?: { url?: string[] } };
  };
  const urls = config.ci?.collect?.url ?? [];
  const expected = lighthouseChecks().map((check) =>
    new URL(check.path, 'http://127.0.0.1:4173').toString(),
  );
  check(
    'Lighthouse URLs come from the inventory',
    JSON.stringify([...urls].sort()) === JSON.stringify([...expected].sort()),
    `got ${urls.join(', ')}`,
  );
  check(
    'Lighthouse URLs are absolute',
    urls.every((url) => url.startsWith('http')),
  );
}

check(
  'public/sitemap.xml matches the inventory',
  existsSync('public/sitemap.xml') && read('public/sitemap.xml') === buildSitemapXml(SITE_ORIGIN),
);
check(
  'public/robots.txt matches the inventory',
  existsSync('public/robots.txt') && read('public/robots.txt') === buildRobotsTxt(SITE_ORIGIN),
);

check(
  'sitemap excludes redirects, aliases, and app-only pages',
  (() => {
    if (!existsSync('public/sitemap.xml')) return false;
    return !/<loc>[^<]*(?:\/n\/|\/pay|\/history|\/debug|\/notifications|\/schedule)(?:\?|<)/.test(
      read('public/sitemap.xml'),
    );
  })(),
);

// --- Summary ----------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} route inventory check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `\nRoute inventory OK: ${routes.length} routes, ${smoke.length} smoke checks, ` +
      `${a11y.length} a11y checks, ${lighthouse.length} Lighthouse checks, ` +
      `${sitemapEntries().length} sitemap URLs.`,
  );
}
