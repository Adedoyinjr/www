# Wraith Protocol Demo

A minimal demo web app for the [Wraith Protocol](https://github.com/wraith-protocol) stealth address SDK. Shows developers how to integrate stealth payments using `@wraith-protocol/sdk` — no backend, no API keys.

Supports two chains:

- **Horizen** (EVM) — wagmi + RainbowKit
- **Stellar** — Freighter wallet

See [docs/vault.md](docs/vault.md) for the browser vault threat model and usage notes.

## Setup

```bash
pnpm install
```

## Development

```bash
pnpm dev
```

## Build

```bash
pnpm build
```

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS
- wagmi v2 + RainbowKit
- @stellar/freighter-api
- @wraith-protocol/sdk
- React Router

## Route inventory and quality checks

Every production URL and its policy lives in `src/routes/manifest.ts`: route kind
(static, dynamic, localized, redirect), localization, indexability, robots
directive, canonical target, smoke/a11y/Lighthouse eligibility, and dynamic
parameter fixtures. The router in `src/routes/router.tsx` is generated from that
inventory, so the app cannot gain a route without a policy.

- `pnpm verify:routes` — CI gate. Validates policies, duplicate/conflicting
  entries, dynamic fixtures, canonicals, sitemap/robots eligibility, router
  drift, generated artifacts, and that smoke/a11y/Lighthouse selections derive
  from the inventory. Fails when a route lacks a policy or the router diverges.
- `pnpm test:routes` — Playwright smoke over every page, redirect, and invalid
  dynamic fixture selected by the inventory.
- `pnpm test:a11y:routes` — axe over every page selected by the inventory.
- `pnpm check-links` — against a built preview (`pnpm build && pnpm preview`),
  checks rendered canonical/robots metadata, internal links, and the generated
  sitemap/robots against the inventory.
- `pnpm lighthouse:config` — writes `lighthouserc.generated.json` with the
  inventory-selected URLs.

Redirect-only paths (`kind: "redirect"`) are never treated as pages: they are
excluded from accessibility, Lighthouse, sitemap, and indexable pages, and are
asserted as redirects. Non-indexable pages are excluded from the sitemap and
receive a `noindex, follow` robots policy; unbounded dynamic routes use their
per-URL meta robots because robots.txt cannot enumerate them. Invalid dynamic
parameter fixtures fall through to the catch-all redirect.
