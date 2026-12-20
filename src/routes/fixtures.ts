import type { RouteEntry } from './manifest';

/**
 * Fixtures for dynamic route parameters. Valid fixtures must match the
 * route's param rules; invalid fixtures must NOT match the route and are
 * expected to fall through to the catch-all redirect. Keeping them here (and
 * not in individual specs) is what makes smoke/accessibility/Lighthouse
 * selections derive from the same inventory.
 */
export interface DynamicFixture {
  routeId: RouteEntry['id'];
  /** Human-readable case name. */
  label: string;
  /** Concrete path. Invalid cases are explicit because they intentionally do not match. */
  path: string;
  valid: boolean;
}

export const dynamicFixtures: DynamicFixture[] = [
  {
    routeId: 'nameProfile',
    label: 'plain name',
    path: '/n/alice',
    valid: true,
  },
  {
    routeId: 'nameProfile',
    label: 'dotted name suffix',
    path: '/n/hiro.wraith',
    valid: true,
  },
  {
    routeId: 'nameProfile',
    label: 'empty name segment',
    path: '/n/',
    valid: false,
  },
  {
    routeId: 'nameProfile',
    label: 'extra path segment',
    path: '/n/alice/extra',
    valid: false,
  },
];
