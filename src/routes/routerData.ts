import { routes, type LoaderId } from './manifest';

export type RouterRoute = { path: string; loadId: LoaderId } | { path: string; redirectTo: string };

export function routerRoutes(): RouterRoute[] {
  return routes.map((route) =>
    route.kind === 'redirect'
      ? { path: route.path, redirectTo: route.redirectTo }
      : { path: route.path, loadId: route.loadId },
  );
}
