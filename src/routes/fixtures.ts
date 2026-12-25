import { routes, type DynamicFixture, type RouteEntry } from './manifest';

export interface DynamicFixtureCase extends DynamicFixture {
  routeId: RouteEntry['id'];
  valid: boolean;
}

export function flattenDynamicFixtures(
  routeList: readonly RouteEntry[] = routes,
): DynamicFixtureCase[] {
  return routeList.flatMap((route) => {
    if (route.kind !== 'dynamic') return [];
    return [
      ...route.validFixtures.map((fixture) => ({ ...fixture, routeId: route.id, valid: true })),
      ...route.invalidFixtures.map((fixture) => ({
        ...fixture,
        routeId: route.id,
        valid: false,
      })),
    ];
  });
}

/** Flat view of the dynamic fixtures declared on each dynamic route. */
export const dynamicFixtures: DynamicFixtureCase[] = flattenDynamicFixtures(routes);

export function fixturesForRoute(routeId: RouteEntry['id']): DynamicFixtureCase[] {
  return dynamicFixtures.filter((fixture) => fixture.routeId === routeId);
}
