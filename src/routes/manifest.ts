/**
 * Single source of truth for every URL the application can serve.
 *
 * The router, smoke/accessibility selections, sitemap, robots, canonical
 * metadata, and the Lighthouse config all read from this module. A route entry
 * carries its own policy, and the discriminated unions make impossible
 * combinations (a redirect with a page loader, a page with a redirect target,
 * a dynamic route without parameter fixtures) unrepresentable or explicitly
 * validated. `scripts/verify-routes.ts` and `src/routes/manifest.test.ts`
 * enforce the same rules at runtime.
 */

export const SITE_ORIGIN = 'https://demo.usewraith.xyz';

/** Concrete path used to exercise the catch-all redirect in checks. */
export const CATCH_ALL_FIXTURE_PATH = '/definitely-not-a-route';

/** Locales shipped by src/i18n. URL-prefixed routes must be a subset. */
export const SUPPORTED_LOCALES = ['en', 'es'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export type LocalizationPolicy =
  | { mode: 'browser-language' }
  | { mode: 'url-prefix'; locales: readonly SupportedLocale[]; defaultLocale: SupportedLocale };

export type RobotsDirective = 'index,follow' | 'noindex,follow';

export interface ParamRule {
  /** Parameter name as it appears in the path pattern (without the colon). */
  name: string;
  /** Full match the decoded path segment must satisfy. */
  pattern: RegExp;
  /** Human-readable constraint, used in failure messages. */
  description: string;
}

export interface DynamicFixture {
  /** Concrete path for this fixture. */
  path: string;
  /** Human-readable case name used in test labels and failures. */
  label: string;
}

export interface RoutePolicy {
  /** Search engines are allowed to index the URL. */
  indexable: boolean;
  /** Robots directive; must agree with `indexable`. */
  robots: RobotsDirective;
  /** Include the URL in sitemap.xml. Only concrete, enumerable pages may set this. */
  includeInSitemap: boolean;
  /**
   * Canonical URL path. For an alias this points at the canonical page; for a
   * redirect it equals `redirectTo`. Omitted means the route's own path (or
   * the resolved concrete path for dynamic routes).
   */
  canonicalPath?: string;
  /** Include in the Playwright smoke suite (redirect/invalid cases included). */
  includeInSmoke: boolean;
  /** Include in the axe accessibility suite (pages only). */
  includeInA11y: boolean;
  /** Include in the Lighthouse run (concrete URLs only). */
  includeInLighthouse: boolean;
  /** How the route's content is localized. */
  localization: LocalizationPolicy;
  /** Optional per-page title override; falls back to the app default. */
  title?: string;
  /** Optional per-page description override; falls back to the app default. */
  description?: string;
  /**
   * Concrete paths to include for dynamic/localized routes when the URL space
   * is enumerable. Omitted or empty for unbounded routes such as /n/:name.
   */
  sitemapPaths?: readonly string[];
}

export interface RouteBase {
  /** Stable identifier used by loaders, selectors, tests, and generated configs. */
  id: string;
  /** Path pattern, e.g. `/n/:name` or `*` for the catch-all. */
  path: string;
  /** Human-readable route name used in test labels and failure output. */
  name: string;
  /** Why the route exists; also used in verify/CI failure messages. */
  description: string;
  policy: RoutePolicy;
}

export const loaderIds = [
  'send',
  'receive',
  'privacy',
  'vault',
  'notifications',
  'schedule',
  'stellarSplit',
  'names',
  'nameProfile',
  'namesAuctions',
  'activity',
  'portfolio',
  'debug',
] as const;

export const LOADER_IDS = loaderIds;

export type LoaderId = (typeof loaderIds)[number];

interface LoadableRouteBase extends RouteBase {
  /** Loader key from src/routes/router.tsx. */
  loadId: LoaderId;
}

export interface StaticRoute extends LoadableRouteBase {
  kind: 'static';
}

export interface DynamicRoute extends LoadableRouteBase {
  kind: 'dynamic';
  /** Rules every dynamic segment must satisfy. */
  params: Record<string, ParamRule>;
  /** Concrete paths that must match the route. */
  validFixtures: readonly DynamicFixture[];
  /** Concrete paths that must NOT match and must fall through to the catch-all. */
  invalidFixtures: readonly DynamicFixture[];
}

export interface LocalizedRoute extends LoadableRouteBase {
  kind: 'localized';
  params: Record<string, ParamRule>;
  validFixtures: readonly DynamicFixture[];
  invalidFixtures: readonly DynamicFixture[];
}

export interface RedirectRoute extends RouteBase {
  kind: 'redirect';
  /** Where redirect-only paths send the visitor. Never rendered as a page. */
  redirectTo: string;
}

export type RouteEntry = StaticRoute | DynamicRoute | LocalizedRoute | RedirectRoute;
export type PageRoute = StaticRoute | DynamicRoute | LocalizedRoute;
export type Route = RouteEntry;

const nameParam: ParamRule = {
  name: 'name',
  // A single non-empty path segment. React Router already excludes `/`, but
  // keeping the rule here means fixtures and resolver failures name the
  // constraint instead of silently treating `/n/` as a valid profile.
  pattern: /^[^/]+$/,
  description: 'a single non-empty path segment with no slash',
};

const browserLanguage = { mode: 'browser-language' } as const;

const routeList = [
  {
    id: 'send',
    path: '/send',
    name: 'Send',
    description: 'Primary send page and the app start URL.',
    kind: 'static',
    loadId: 'send',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'receive',
    path: '/receive',
    name: 'Receive',
    description: 'Receive page and key derivation/scan flow.',
    kind: 'static',
    loadId: 'receive',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'pay',
    path: '/pay',
    name: 'Payment link',
    description:
      'Payment-link entry point consumed by QR codes and shared links; renders the send flow but canonicalizes to /send and stays out of search results.',
    kind: 'static',
    loadId: 'send',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      canonicalPath: '/send',
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
  {
    id: 'privacy',
    path: '/privacy',
    name: 'Privacy',
    description: 'Privacy policy page.',
    kind: 'static',
    loadId: 'privacy',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'vault',
    path: '/vault',
    name: 'Vault',
    description: 'Vault feature page.',
    kind: 'static',
    loadId: 'vault',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'notifications',
    path: '/notifications',
    name: 'Notifications',
    description: 'Authenticated notification inbox; app-only and deliberately not indexed.',
    kind: 'static',
    loadId: 'notifications',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
  {
    id: 'schedule',
    path: '/schedule',
    name: 'Schedule',
    description: 'Scheduled-payment UI; app-only and deliberately not indexed.',
    kind: 'static',
    loadId: 'schedule',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
  {
    id: 'stellarSplit',
    path: '/stellar/split',
    name: 'Stellar Split',
    description: 'Stellar split-payment page.',
    kind: 'static',
    loadId: 'stellarSplit',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'names',
    path: '/names',
    name: 'Names',
    description: 'Wraith Name registry/browse page.',
    kind: 'static',
    loadId: 'names',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'nameProfile',
    path: '/n/:name',
    name: 'Name profile',
    description: 'Dynamic Wraith Name profile keyed by the name path segment.',
    kind: 'dynamic',
    loadId: 'nameProfile',
    params: { name: nameParam },
    validFixtures: [
      { path: '/n/alice', label: 'plain name' },
      { path: '/n/hiro.wraith', label: 'dotted name suffix' },
    ],
    invalidFixtures: [
      { path: '/n/', label: 'empty name segment' },
      { path: '/n/alice/extra', label: 'extra path segment' },
    ],
    policy: {
      // Profiles are indexable, but the URL space is unbounded, so the static
      // sitemap cannot enumerate them. Concrete paths can be added through
      // sitemapPaths if a data-driven sitemap is ever required.
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'namesAuctions',
    path: '/names/auctions',
    name: 'Name auctions',
    description: 'Wraith Name auction page.',
    kind: 'static',
    loadId: 'namesAuctions',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'activity',
    path: '/activity',
    name: 'Activity',
    description: 'Activity feed page.',
    kind: 'static',
    loadId: 'activity',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'history',
    path: '/history',
    name: 'History alias',
    description:
      'Legacy alias for /activity; renders the same page but canonicalizes and excludes it from search results.',
    kind: 'static',
    loadId: 'activity',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      canonicalPath: '/activity',
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
  {
    id: 'portfolio',
    path: '/portfolio',
    name: 'Portfolio',
    description: 'Portfolio page.',
    kind: 'static',
    loadId: 'portfolio',
    policy: {
      indexable: true,
      robots: 'index,follow',
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
      localization: browserLanguage,
    },
  },
  {
    id: 'debug',
    path: '/debug',
    name: 'Debug',
    description: 'Developer tooling page; app-only and deliberately not indexed.',
    kind: 'static',
    loadId: 'debug',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
  {
    id: 'catchAll',
    path: '*',
    name: 'Catch-all redirect',
    description: 'Redirect-only fallback for unknown paths; never a page.',
    kind: 'redirect',
    redirectTo: '/send',
    policy: {
      indexable: false,
      robots: 'noindex,follow',
      includeInSitemap: false,
      canonicalPath: '/send',
      includeInSmoke: true,
      includeInA11y: false,
      includeInLighthouse: false,
      localization: browserLanguage,
    },
  },
] as const satisfies readonly RouteEntry[];

export const routes: readonly RouteEntry[] = routeList;

export function getRoute(id: string): Route | undefined {
  return routes.find((route) => route.id === id);
}

export function isPage(route: Route): route is PageRoute {
  return route.kind !== 'redirect';
}

export function isRedirect(route: Route): route is RedirectRoute {
  return route.kind === 'redirect';
}

export function catchAllRedirect(): RedirectRoute {
  const route = getRoute('catchAll');
  if (!route || !isRedirect(route)) {
    throw new Error('Route manifest is missing the catch-all redirect entry.');
  }
  return route;
}

function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname || '/';
}

function matchPattern(route: PageRoute, pathname: string): Record<string, string> | null {
  const path = normalizePath(pathname);
  const patternParts = route.path.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const patternPart = patternParts[index];
    const pathPart = pathParts[index];

    if (patternPart.startsWith(':')) {
      if (route.kind === 'static') return null;
      const rule = route.params[patternPart.slice(1)];
      if (!rule) return null;
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        return null;
      }
      if (!rule.pattern.test(decoded)) return null;
      params[rule.name] = decoded;
    } else if (patternPart !== pathPart) {
      return null;
    }
  }

  return params;
}

/**
 * Resolve a pathname against the inventory. Pages win over the catch-all and
 * the first matching page in manifest order wins (static routes are declared
 * before dynamic ones). Unknown paths, and dynamic paths that violate their
 * parameter rules, resolve to the redirect entry.
 */
export function resolveRouteEntry(
  pathname: string,
  routeList: readonly RouteEntry[] = routes,
): { route: Route; params: Record<string, string> } | undefined {
  for (const route of routeList) {
    if (isRedirect(route)) continue;
    const params = matchPattern(route, pathname);
    if (params) return { route, params };
  }

  const redirect = routeList.find(isRedirect);
  if (!redirect) return undefined;
  return { route: redirect, params: {} };
}

/** Concrete canonical path for a route, including dynamic param values. */
export function canonicalPathFor(route: Route, params: Record<string, string> = {}): string {
  if (isRedirect(route)) return route.redirectTo;

  const explicit = route.policy.canonicalPath;
  if (explicit) return explicit;

  if (route.kind === 'dynamic' || route.kind === 'localized') {
    return route.path.replace(/:([^/]+)/g, (_match, key: string) =>
      encodeURIComponent(params[key] ?? ''),
    );
  }

  return route.path;
}

export function robotsMetaFor(indexable: boolean): string {
  return indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow';
}
