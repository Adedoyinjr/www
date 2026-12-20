import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SITE_ORIGIN, canonicalPathFor, resolveRouteEntry, robotsMetaFor } from '@/routes/manifest';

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
 * policy.
 */
export function RouteMeta() {
  const location = useLocation();
  const resolved = resolveRouteEntry(location.pathname);
  const route = resolved?.route;
  const params = resolved?.params ?? {};
  const canonicalPath = route ? canonicalPathFor(route, params) : '/send';
  const absoluteCanonical = new URL(canonicalPath, SITE_ORIGIN).toString();
  const metaKey = route ? `${route.id}|${location.pathname}` : '';

  useEffect(() => {
    if (!route) return;

    const title = route.policy.title ?? DEFAULT_TITLE;
    const description = route.policy.description ?? DEFAULT_DESCRIPTION;

    document.title = title;
    setMeta('name', 'description', description);
    setMeta('name', 'robots', robotsMetaFor(route.policy.indexable));
    setCanonical(absoluteCanonical);
    setMeta('property', 'og:url', absoluteCanonical);
    setMeta('property', 'og:title', title);
    setMeta('name', 'twitter:title', title);
    setMeta('property', 'og:description', description);
    setMeta('name', 'twitter:description', description);
  }, [metaKey, absoluteCanonical, route]);

  return null;
}
