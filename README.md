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

## Route inventory and quality checks

All URLs and their policies live in `src/routes/manifest.ts`: static, dynamic,
localized, and redirect routes; indexable/sitemap/smoke/a11y/Lighthouse flags;
and dynamic parameter rules. The router in `src/routes/router.tsx` is generated
from that inventory, so the application cannot gain a route without a policy.

- `pnpm verify:routes` — CI gate. Fails when a route lacks a policy, a dynamic
  fixture is invalid, the router drifts from the manifest, the generated
  sitemap/robots are stale, or a check keeps a private route array.
- `pnpm test:routes` — smoke over every page, redirect, and invalid dynamic
  fixture selected by the inventory.
- `pnpm test:a11y:routes` — axe over every page selected by the inventory.
- `pnpm check-links` — against a built preview, checks rendered canonical/robots
  metadata and internal links against the inventory and generated artifacts.
- `pnpm lighthouse:config` — writes `lighthouserc.generated.json` with the
  inventory-selected URLs.

Redirect-only paths (`kind: "redirect"`) are never treated as pages: they are
excluded from accessibility, Lighthouse, sitemap, and robots, and asserted as
redirects. Dynamic routes use fixtures in `src/routes/fixtures.ts` for valid and
invalid parameters; invalid fixtures fall through to the catch-all redirect.

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS
- wagmi v2 + RainbowKit
- @stellar/freighter-api
- @wraith-protocol/sdk
- React Router
