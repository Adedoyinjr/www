import { describe, expect, it } from 'vitest';
import { canonicalPathFor, resolveRouteEntry, routes } from './manifest';
import { dynamicFixtures } from './fixtures';
import {
  a11yChecks,
  buildRobotsTxt,
  buildSitemapXml,
  lighthouseChecks,
  smokeChecks,
} from './selectors';

describe('route inventory', () => {
  it('resolves static, dynamic, and catch-all routes', () => {
    expect(resolveRouteEntry('/send')?.route.id).toBe('send');
    expect(resolveRouteEntry('/n/alice')?.route.id).toBe('nameProfile');
    expect(resolveRouteEntry('/n/alice')?.params.name).toBe('alice');
    expect(resolveRouteEntry('/not-a-route')?.route.id).toBe('catchAll');
  });

  it('builds sitemap and robots selections from the inventory', () => {
    const sitemap = buildSitemapXml();
    expect(sitemap).toContain('https://demo.usewraith.xyz/send');
    expect(sitemap).not.toContain('/pay');
    expect(sitemap).not.toContain('/debug');
    expect(sitemap).not.toContain('/n/:name');

    const robots = buildRobotsTxt();
    expect(robots).toContain('Disallow: /debug');
    expect(robots).toContain('Sitemap: https://demo.usewraith.xyz/sitemap.xml');
  });

  it('keeps redirect-only paths out of page selections', () => {
    expect(smokeChecks().some((check) => check.kind === 'redirect')).toBe(true);
    expect(a11yChecks().every((check) => check.kind === 'page')).toBe(true);
    expect(lighthouseChecks().every((check) => check.kind === 'page')).toBe(true);
  });

  it('has valid and invalid dynamic fixtures', () => {
    expect(dynamicFixtures.some((fixture) => fixture.valid)).toBe(true);
    expect(dynamicFixtures.some((fixture) => !fixture.valid)).toBe(true);
    expect(resolveRouteEntry('/n/alice')?.route.id).toBe('nameProfile');
    expect(resolveRouteEntry('/n/')?.route.id).toBe('catchAll');
    expect(resolveRouteEntry('/n/alice/extra')?.route.id).toBe('catchAll');
  });

  it('resolves alias canonicals', () => {
    const pay = routes.find((route) => route.id === 'pay')!;
    const history = routes.find((route) => route.id === 'history')!;
    expect(canonicalPathFor(pay)).toBe('/send');
    expect(canonicalPathFor(history)).toBe('/activity');
  });
});
