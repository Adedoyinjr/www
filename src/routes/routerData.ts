import { routes, type LoaderId, type RouteEntry } from './manifest';

export type RouterRoute = { path: string; loadId: LoaderId } | { path: string; redirectTo: string };

/**
 * The route table is generated from the typed inventory. This is the only
 * place route elements are assembled, so the router, smoke/a11y/Lighthouse
 * selections, sitemap, robots, and canonical metadata cannot drift.
 */
export function routerRoutes(routeList: readonly RouteEntry[] = routes): RouterRoute[] {
  return routeList.map((route) =>
    route.kind === 'redirect'
      ? { path: route.path, redirectTo: route.redirectTo }
      : { path: route.path, loadId: route.loadId },
  );
}
