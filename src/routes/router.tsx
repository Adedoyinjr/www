import type { ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LazyPage } from '@/components/RouteErrorBoundary';
import { RouteMeta } from '@/components/RouteMeta';
import { routerRoutes, type RouterRoute } from './routerData';

const loaders = {
  send: () => import('@/pages/Send'),
  receive: () => import('@/pages/Receive'),
  privacy: () => import('@/pages/Privacy'),
  vault: () => import('@/pages/Vault'),
  notifications: () => import('@/pages/Notifications'),
  schedule: () => import('@/pages/Schedule'),
  stellarSplit: () => import('@/pages/StellarSplit'),
  names: () => import('@/pages/Names'),
  nameProfile: () => import('@/pages/NameProfile'),
  namesAuctions: () => import('@/pages/NamesAuctions'),
  activity: () => import('@/pages/Activity'),
  portfolio: () => import('@/pages/Portfolio'),
  debug: () => import('@/pages/Debug'),
} satisfies Record<string, () => Promise<{ default: ComponentType }>>;

function routeElement(route: RouterRoute) {
  // RouteMeta lives inside the matched route so it describes the destination
  // currently rendered. Redirects surface their target's canonical/robots.
  if ('redirectTo' in route) {
    return (
      <>
        <RouteMeta />
        <Navigate to={route.redirectTo} replace />
      </>
    );
  }
  return (
    <>
      <RouteMeta />
      <LazyPage loader={loaders[route.loadId]} />
    </>
  );
}

/**
 * Route table is generated from the typed inventory in ./manifest. Keep this
 * module the only place route elements are assembled so the router, smoke,
 * a11y, sitemap, robots, canonical, and Lighthouse selections cannot drift.
 */
export function AppRoutes() {
  return (
    <Routes>
      {routerRoutes().map((route) => (
        <Route key={route.path} path={route.path} element={routeElement(route)} />
      ))}
    </Routes>
  );
}
