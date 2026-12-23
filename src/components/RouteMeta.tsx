import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  SITE_ORIGIN,
  canonicalPathFor,
  isRedirect,
  resolveRouteEntry,
  robotsMetaFor,
} from '@/routes/manifest';

const DEFAULT_TITLE = 'Wraith Demo — Stealth Address SDK';
const DEFAULT_DESCRIPTION =
  'A developer demo for the Wraith Protocol stealth address SDK. Send and receive private payments on Horizen and Stellar.';

function setMeta(attribute: 'name' | 'property', key: string, content: string) {
  let meta = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attribute, key);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
}

function setCanonical(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

/**
 * Keeps document metadata aligned with the route inventory: canonical URL,
 * robots indexability, and OG/Twitter URL. The router renders from the same
 * inventory, so a route cannot be reachable with stale or missing canonical
 * policy. Name profiles derive their title/description from the resolved
 * dynamic parameter while still using the manifest for canonical/robots.
 */
export function RouteMeta() {
  const location = useLocation();
  const resolved = resolveRouteEntry(location.pathname);
  const route = resolved?.route;
  const params = resolved?.params ?? {};
  const redirectRoute = route && isRedirect(route) ? route : undefined;
  // A redirect advertises the target's canonical/robots policy rather than a
  // noindex of its own, so the head is correct even if the redirect render is
  // the last one committed.
  const target = redirectRoute ? resolveRouteEntry(redirectRoute.redirectTo)?.route : undefined;
  const effectiveRoute = target ?? route;
  const effectiveParams = redirectRoute ? {} : params;
  const canonicalPath = redirectRoute
    ? redirectRoute.redirectTo
    : effectiveRoute
      ? canonicalPathFor(effectiveRoute, effectiveParams)
      : '/send';
  const absoluteCanonical = new URL(canonicalPath, SITE_ORIGIN).toString();
  const name = effectiveRoute?.id === 'nameProfile' ? effectiveParams.name : undefined;
  const title = effectiveRoute?.policy.title ?? (name ? `${name} — Wraith Name` : DEFAULT_TITLE);
  const description =
    effectiveRoute?.policy.description ??
    (name ? `Send payments to ${name} on Wraith Protocol.` : DEFAULT_DESCRIPTION);

  useEffect(() => {
    if (!effectiveRoute) return;

    document.title = title;
    setMeta('name', 'description', description);
    setMeta('name', 'robots', robotsMetaFor(effectiveRoute.policy.indexable));
    setCanonical(absoluteCanonical);
    setMeta('property', 'og:url', absoluteCanonical);
    setMeta('property', 'og:title', title);
    setMeta('name', 'twitter:title', title);
    setMeta('property', 'og:description', description);
    setMeta('name', 'twitter:description', description);
  }, [effectiveRoute, route, title, description, absoluteCanonical]);

  return null;
}
