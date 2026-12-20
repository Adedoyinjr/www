/**
 * Single source of truth for every URL the application can serve.
 *
 * The router, smoke/accessibility selection, sitemap, robots, canonical
 * metadata, and the Lighthouse config all read from this module. Adding a
 * route without a policy is a type error; adding a `<Route>` outside the
 * manifest is caught by scripts/verify-routes.ts.
 */

export const SITE_ORIGIN = 'https://demo.usewraith.xyz';

export const CATCH_ALL_FIXTURE_PATH = '/definitely-not-a-route';

export type RouteKind = 'static' | 'dynamic' | 'localized' | 'redirect';

export interface ParamRule {
  /** Parameter name as it appears in the path pattern (without the colon). */
  name: string;
  /** Full match the decoded path segment must satisfy. */
  pattern: RegExp;
  /** Human-readable constraint, used in failure messages. */
  description: string;
}

export interface RoutePolicy {
  /** Search engines are allowed to index the URL. */
  indexable: boolean;
  /** Include the URL in sitemap.xml (implies a concrete, enumerable path). */
  includeInSitemap: boolean;
  /**
   * Canonical URL path. Defaults to the route path for pages and the redirect
   * target for redirects. Aliases point at their canonical page here.
   */
  canonicalPath?: string;
  /** Include in the Playwright smoke suite. */
  includeInSmoke: boolean;
  /** Include in the axe accessibility suite. Redirect-only paths are not pages. */
  includeInA11y: boolean;
  /** Include in the Lighthouse run. */
  includeInLighthouse: boolean;
  /** Required for localized routes; the language segment value. */
  language?: string;
  /** Optional per-page title override; falls back to the app default. */
  title?: string;
  /** Optional per-page description override; falls back to the app default. */
  description?: string;
  /**
   * Concrete paths to include for dynamic/localized routes when the URL
   * space is enumerable. Omitted for unbounded routes such as /n/:name.
   */
  sitemapPaths?: string[];
}

export interface RouteBase {
  /** Stable identifier used by loaders, tests, and generated configs. */
  id: string;
  /** Path pattern, e.g. `/n/:name` or `*` for the catch-all. */
  path: string;
  /** Human-readable route name used in test labels and failure output. */
  name: string;
  /** Why the route exists; also used in verify/CI failure messages. */
  description: string;
  policy: RoutePolicy;
}

export interface StaticRoute extends RouteBase {
  kind: 'static';
  /** Loader key from src/routes/router.tsx. */
  loadId: LoaderId;
}

export interface DynamicRoute extends RouteBase {
  kind: 'dynamic';
  loadId: LoaderId;
  /** Rules every dynamic segment must satisfy. */
  params: Record<string, ParamRule>;
}

export interface LocalizedRoute extends RouteBase {
  kind: 'localized';
  loadId: LoaderId;
  params: Record<string, ParamRule>;
}

export interface RedirectRoute extends RouteBase {
  kind: 'redirect';
  /** Where redirect-only paths send the visitor. Never rendered as a page. */
  redirectTo: string;
}

export type RouteEntry = StaticRoute | DynamicRoute | LocalizedRoute | RedirectRoute;
export type PageRoute = StaticRoute | DynamicRoute | LocalizedRoute;
export type Route = RouteEntry;

const loaderIds = [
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

export type LoaderId = (typeof loaderIds)[number];

const nameParam: ParamRule = {
  name: 'name',
  // A single non-empty path segment. React Router already excludes `/`, but
  // keeping the rule here means fixtures and resolver failures name the
  // constraint instead of silently treating `/n/` as a valid profile.
  pattern: /^[^/]+$/,
  description: 'a single non-empty path segment with no slash',
};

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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
    },
  },
  {
    id: 'pay',
    path: '/pay',
    name: 'Payment link',
    description:
      'Payment-link entry point consumed by QR codes and shared links; canonicalizes to /send so it cannot compete with it.',
    kind: 'static',
    loadId: 'send',
    policy: {
      indexable: false,
      includeInSitemap: false,
      canonicalPath: '/send',
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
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
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
    policy: {
      // Profiles are indexable, but the URL space is unbounded, so the
      // static sitemap cannot enumerate them. Concrete paths can be added
      // via policy.sitemapPaths if a data-driven sitemap is ever required.
      indexable: true,
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: false,
      canonicalPath: '/activity',
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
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
      includeInSitemap: true,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: true,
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
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: true,
      includeInLighthouse: false,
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
      includeInSitemap: false,
      includeInSmoke: true,
      includeInA11y: false,
      includeInLighthouse: false,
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
 * Resolve a pathname against the inventory. Pages win over the catch-all;
 * the first matching page in manifest order wins (static routes are declared
 * before dynamic ones). Unknown paths resolve to the redirect entry.
 */
export function resolveRouteEntry(
  pathname: string,
): { route: Route; params: Record<string, string> } | undefined {
  for (const route of routes) {
    if (isRedirect(route)) continue;
    const params = matchPattern(route, pathname);
    if (params) return { route, params };
  }

  const redirect = catchAllRedirect();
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
