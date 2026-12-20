import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SITE_ORIGIN,
  canonicalPathFor,
  isPage,
  isRedirect,
  resolveRouteEntry,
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
import { dynamicFixtures } from '../src/routes/fixtures';
import { routerRoutes } from '../src/routes/routerData';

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

// --- Inventory shape -----------------------------------------------------
const ids = routes.map((route) => route.id);
const paths = routes.map((route) => route.path);
check('route ids are unique', new Set(ids).size === ids.length);
check('route paths are unique', new Set(paths).size === paths.length);

const policyProblems: string[] = [];
for (const route of routes) {
  for (const key of [
    'indexable',
    'includeInSitemap',
    'includeInSmoke',
    'includeInA11y',
    'includeInLighthouse',
  ] as const) {
    if (typeof route.policy[key] !== 'boolean') {
      policyProblems.push(`${route.id}.policy.${key} is not a boolean`);
    }
  }
}
check('every route has an explicit policy', policyProblems.length === 0, policyProblems.join('; '));

for (const route of routes) {
  if (isRedirect(route)) {
    check(
      `${route.id} is a redirect with a concrete target`,
      route.redirectTo.startsWith('/') && route.redirectTo.length > 1,
      route.redirectTo,
    );
    check(
      `${route.id} redirect is non-indexable and non-sitemap`,
      route.policy.indexable === false && route.policy.includeInSitemap === false,
    );
    check(
      `${route.id} redirect is excluded from a11y and Lighthouse`,
      route.policy.includeInA11y === false && route.policy.includeInLighthouse === false,
    );
  } else {
    check(`${route.id} page has a loader`, Boolean(route.loadId));

    if (route.kind === 'localized') {
      check(`${route.id} localized route declares a language`, Boolean(route.policy.language));
      check(
        `${route.id} localized route declares a language param`,
        Object.prototype.hasOwnProperty.call(route.params, 'lang'),
      );
    }

    for (const path of route.policy.sitemapPaths ?? []) {
      const resolved = resolveRouteEntry(path);
      check(
        `${route.id} sitemapPaths entry ${path} belongs to the route`,
        resolved?.route.id === route.id,
        resolved ? resolved.route.id : 'no match',
      );
    }
  }
}

// --- Dynamic fixtures ----------------------------------------------------
for (const route of routes) {
  if (route.kind !== 'dynamic') continue;

  const fixtures = dynamicFixtures.filter((fixture) => fixture.routeId === route.id);
  const valid = fixtures.filter((fixture) => fixture.valid);
  const invalid = fixtures.filter((fixture) => !fixture.valid);

  check(`${route.id} has at least one valid fixture`, valid.length > 0);
  check(`${route.id} has at least one invalid fixture`, invalid.length > 0);

  for (const fixture of valid) {
    const resolved = resolveRouteEntry(fixture.path);
    check(
      `${route.id} valid fixture ${fixture.path} resolves to the route`,
      resolved?.route.id === route.id,
      resolved ? resolved.route.id : 'no match',
    );
    for (const [key, rule] of Object.entries(route.params)) {
      check(
        `${route.id} fixture ${fixture.path} satisfies param ${key}`,
        rule.pattern.test(resolved?.params[key] ?? ''),
        resolved?.params[key] ?? '<missing>',
      );
    }
  }

  for (const fixture of invalid) {
    const resolved = resolveRouteEntry(fixture.path);
    check(
      `${route.id} invalid fixture ${fixture.path} falls through to the catch-all`,
      resolved?.route.id === 'catchAll',
      resolved ? resolved.route.id : 'no match',
    );
  }
}

// --- Selections -----------------------------------------------------------
const smoke = smokeChecks();
const a11y = a11yChecks();
const lighthouse = lighthouseChecks();

for (const route of routes) {
  check(
    `smoke selection matches policy for ${route.id}`,
    smoke.some((check_) => check_.routeId === route.id) === route.policy.includeInSmoke,
  );
}

for (const route of routes) {
  if (isRedirect(route)) {
    check(
      `a11y excludes redirect ${route.id}`,
      !a11y.some((check_) => check_.routeId === route.id),
    );
    check(
      `lighthouse excludes redirect ${route.id}`,
      !lighthouse.some((check_) => check_.routeId === route.id),
    );
    continue;
  }

  if (route.policy.includeInA11y) {
    check(
      `a11y includes page ${route.id}`,
      a11y.some((check_) => check_.routeId === route.id && check_.kind === 'page'),
    );
  } else {
    check(`a11y excludes page ${route.id}`, !a11y.some((check_) => check_.routeId === route.id));
  }

  if (route.policy.includeInLighthouse) {
    check(
      `lighthouse includes page ${route.id}`,
      lighthouse.some((check_) => check_.routeId === route.id && check_.kind === 'page'),
    );
  } else {
    check(
      `lighthouse excludes page ${route.id}`,
      !lighthouse.some((check_) => check_.routeId === route.id),
    );
  }
}

check(
  'a11y never audits redirect-only paths',
  a11y.every((check_) => check_.kind === 'page'),
);
check(
  'lighthouse never audits redirect-only paths',
  lighthouse.every((check_) => check_.kind === 'page'),
);

// --- Canonicals ------------------------------------------------------------
for (const route of routes) {
  if (isRedirect(route)) {
    check(
      `canonical for redirect ${route.id} is its target`,
      canonicalPathFor(route) === route.redirectTo,
    );
    continue;
  }

  if (route.kind !== 'static') continue; // dynamic/localized canonicals are checked via fixtures below

  const canonical = canonicalPathFor(route);
  const resolved = routeForPath(canonical);

  check(
    `canonical for ${route.id} resolves to a page`,
    Boolean(resolved) && isPage(resolved!),
    canonical,
  );
  check(`canonical for ${route.id} has no unset params`, !canonical.includes(':'), canonical);

  if (route.policy.indexable) {
    check(`indexable ${route.id} canonical is self`, canonical === route.path, canonical);
  } else if (route.policy.canonicalPath) {
    check(
      `alias ${route.id} canonical targets ${route.policy.canonicalPath}`,
      canonical === route.policy.canonicalPath,
      canonical,
    );
  }
}

for (const fixture of dynamicFixtures.filter((entry) => entry.valid)) {
  const resolved = resolveRouteEntry(fixture.path);
  if (!resolved) {
    check(`canonical for dynamic fixture ${fixture.path} resolves`, false);
    continue;
  }
  const canonical = canonicalPathFor(resolved.route, resolved.params);
  check(
    `canonical for dynamic fixture ${fixture.path} is concrete`,
    !canonical.includes(':') && resolveRouteEntry(canonical)?.route.id === resolved.route.id,
    canonical,
  );
}

// --- Sitemap / robots artifacts --------------------------------------------
const sitemap = sitemapEntries();
check(
  'sitemap has no duplicate paths',
  new Set(sitemap.map((entry) => entry.path)).size === sitemap.length,
);
check(
  'sitemap only contains concrete pages',
  sitemap.every((entry) => {
    const route = routeForPath(entry.path);
    return Boolean(route) && isPage(route!) && !route!.path.includes(':');
  }),
);
check(
  'sitemap only contains indexable, sitemap-enabled pages',
  sitemap.every((entry) => {
    const route = routeForPath(entry.path);
    return Boolean(route) && route!.policy.indexable && route!.policy.includeInSitemap;
  }),
);
check(
  'sitemap includes every static indexable page',
  routes
    .filter(
      (route) =>
        isPage(route) &&
        route.kind === 'static' &&
        route.policy.indexable &&
        route.policy.includeInSitemap,
    )
    .every((route) => sitemap.some((entry) => entry.path === route.path)),
);

const disallows = robotsDisallowPaths();
check('robots never disallows the wildcard', !disallows.includes('*'));
check(
  'robots disallows only non-indexable concrete pages/redirects',
  disallows.every((path) => {
    const route = routeForPath(path);
    if (!route) return false;
    if (isRedirect(route)) return route.path !== '*';
    return route.kind === 'static' && !route.policy.indexable;
  }),
);
check(
  'robots disallows every non-indexable static page',
  routes
    .filter((route) => isPage(route) && route.kind === 'static' && !route.policy.indexable)
    .every((route) => disallows.includes(route.path)),
);
check(
  'robots disallows concrete redirects',
  routes
    .filter((route) => isRedirect(route) && route.path !== '*')
    .every((route) => disallows.includes(route.path)),
);

check(
  'public/sitemap.xml matches the inventory',
  existsSync('public/sitemap.xml') && read('public/sitemap.xml') === buildSitemapXml(SITE_ORIGIN),
);
check(
  'public/robots.txt matches the inventory',
  existsSync('public/robots.txt') && read('public/robots.txt') === buildRobotsTxt(SITE_ORIGIN),
);

// --- Router / app / quality consumers --------------------------------------
const app = read('src/App.tsx');
check(
  'App.tsx no longer declares routes inline',
  !app.includes('<Route path=') && !app.includes('<Routes>'),
);
check('App.tsx renders the inventory-driven router', app.includes('<AppRoutes'));

const routerData = read('src/routes/routerData.ts');
check(
  'routerData is generated from the manifest',
  routerData.includes('routes.map') && routerData.includes("from './manifest'"),
);

const router = read('src/routes/router.tsx');
check('router consumes routerRoutes()', router.includes('routerRoutes()'));
check(
  'router has no inline route paths',
  !/path=[`'"][^`'"]*\//.test(router),
  'route paths must come from the manifest',
);

const generatedRoutes = routerRoutes();
check(
  'router routes match the manifest paths',
  JSON.stringify(generatedRoutes.map((route) => route.path)) === JSON.stringify(paths),
);
check(
  'router entries are complete',
  generatedRoutes.every((route) =>
    'redirectTo' in route ? route.redirectTo.length > 1 : Boolean(route.loadId),
  ),
);

const consumers = [
  'tests/routes.spec.ts',
  'tests/a11y/routes.spec.ts',
  'scripts/sitemap.ts',
  'scripts/robots.ts',
  'scripts/check-links.ts',
  'scripts/lighthouse.config.ts',
];
for (const file of consumers) {
  check(`${file} exists`, existsSync(file));
  if (!existsSync(file)) continue;
  const text = read(file);
  check(
    `${file} consumes the route inventory`,
    text.includes('src/routes/selectors') || text.includes('src/routes/manifest'),
    'expected an import from the inventory',
  );
  check(`${file} has no private route array`, !/const\s+routes\s*=\s*\[/.test(text));
}

check('lighthouserc.generated.json exists', existsSync('lighthouserc.generated.json'));
if (existsSync('lighthouserc.generated.json')) {
  const config = JSON.parse(read('lighthouserc.generated.json')) as {
    ci?: { collect?: { url?: string[] } };
  };
  const urls = config.ci?.collect?.url ?? [];
  const urlPaths = urls.map((url) => new URL(url).pathname).sort();
  const expected = lighthouseChecks()
    .map((check_) => check_.path)
    .sort();
  check(
    'lighthouse URLs come from the inventory',
    JSON.stringify(urlPaths) === JSON.stringify(expected),
    `got ${urlPaths.join(', ')}`,
  );
  check(
    'lighthouse URLs are absolute',
    urls.every((url) => url.startsWith('http')),
  );
}

// --- Summary ----------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} route inventory check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `\nRoute inventory OK: ${routes.length} routes, ${smoke.length} smoke checks, ` +
      `${a11y.length} a11y checks, ${lighthouse.length} Lighthouse checks, ` +
      `${sitemap.length} sitemap URLs.`,
  );
}
