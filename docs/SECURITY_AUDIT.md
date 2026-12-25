# Dependency security audit

Tracking issue: [#223 — Remediate critical demo runtime dependency findings](https://github.com/wraith-protocol/demo/issues/223).

This document records how the production dependency audit for the demo is kept
healthy and lists every finding we knowingly accept, who owns it, and when it
must be re-checked. CI enforces the baseline described here.

## Policy

- **No critical findings are ever accepted.** `pnpm audit:gate` (run in CI)
  fails the build as soon as a critical production finding appears.
- Direct dependencies are kept on patched releases.
- When a transitive finding has no patched release (or upgrading would break a
  supported chain integration), it is recorded in [Accepted findings](#accepted-findings)
  with an owner and an expiry date instead of being silently ignored.
- The accepted baseline is small and is expected to shrink, never grow.

## Result

`pnpm audit --prod` on the tree before and after this change:

| Severity  | Before | After |
| --------- | -----: | ----: |
| Critical  |      1 |     0 |
| High      |     20 |     0 |
| Moderate  |     19 |     0 |
| Low       |      4 |     1 |
| **Total** |     44 |     1 |

The single remaining finding is `elliptic` (low). Upstream lists no patched
release (`patched_versions` is `<0.0.0`), so it is documented in
[Accepted findings](#accepted-findings) with an owner and an expiry.

The earlier remediation in #225 left one accepted high (`braces`) and a small
set of moderates/lows. That baseline is superseded by this change: the current
lockfile no longer contains the `braces` path, and new advisories published
against the pinned transitives are what the overrides below remediate. The
override table is the current authority.

## How to run the audit

```bash
pnpm audit:prod   # human-readable production audit
pnpm audit:gate   # what CI enforces (exit non-zero on regression)
```

`pnpm audit:gate` runs `pnpm audit --prod --json`, compares the severity counts
against the baseline in `scripts/audit-gate.mjs`, and prints a summary. The gate
fails when the audit does not return a successful result — a registry error
(`{"error": {...}}`), non-JSON output, or a payload without
`metadata.vulnerabilities`. An unsuccessful audit is never read as zero
findings; `scripts/audit-gate.test.mjs` guards that regression.

## Remediation applied

### Direct dependencies upgraded

| Package                      | From              | To                | Why                                                    |
| ---------------------------- | ----------------- | ----------------- | ------------------------------------------------------ |
| `react-router-dom`           | `^7.6.0`          | `^7.18.4`         | Resolves the `react-router` advisories.                |
| `@stellar/stellar-sdk`       | `^13.1.0`         | `^13.3.0`         | Latest patched 13.x; avoids a breaking major API jump. |
| `@ckb-ccc/ccc`               | `^1.1.25`         | `^1.3.6`          | Patched 1.x line (CKB).                                |
| `wagmi`                      | `^2.14.0`         | `^2.19.5`         | Latest 2.x (RainbowKit 2.x is not compatible with v3). |
| `@rainbow-me/rainbowkit`     | `^2.2.0`          | `^2.2.11`         | Matches the wagmi 2.x line.                            |
| `viem`                       | `^2.23.0`         | `^2.57.7`         | Patched 2.x.                                           |
| `@solana/web3.js`            | `^1.98.4`         | `^1.99.0`         | Latest patched 1.x.                                    |
| `@solana/wallet-adapter-*`   | `0.9.27`/`0.9.29` | `0.9.28`/`0.9.30` | Latest patched adapters.                               |
| `@walletconnect/core`        | `^2.23.10`        | `^2.26.0`         | Latest patched 2.x.                                    |
| `@walletconnect/sign-client` | `^2.23.10`        | `^2.26.0`         | Latest patched 2.x.                                    |
| `@tanstack/react-query`      | `^5.64.0`         | `^5.104.3`        | Latest patched 5.x.                                    |

### Transitive dependencies forced via `pnpm.overrides`

Some findings live deep in the tree and are only reachable by forcing a patched
version with `pnpm.overrides` (see `package.json`). Except where noted, every
override stays within a range the consumer already declares, so runtime
behaviour is preserved:

| Override (package selector)                   | Forced to | Reported advisories                                               |
| --------------------------------------------- | --------- | ----------------------------------------------------------------- |
| `axios`                                       | `1.22.0`  | GHSA-6746-99mh-37fc, GHSA-26pv-57r2-4g6r                          |
| `browserslist`                                | `4.29.3`  | GHSA-c83g-rgw3-j3cx, GHSA-73wf-gq98-2v4g                          |
| `cross-spawn`                                 | `7.1.1`   | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f     |
| `css-what`                                    | `8.1.0`   | GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff     |
| `decode-uri-component`                        | `0.5.1`   | GHSA-qr28-fpjm-wq7f, GHSA-vcc3-ghjq-m6fr                          |
| `es-toolkit`                                  | `1.53.1`  | GHSA-mc5p-3gj7-h877                                               |
| `form-data`                                   | `4.0.6`   | GHSA-hmw2-7cc7-3qxx                                               |
| `follow-redirects`                            | `1.16.2`  | GHSA-q3jh-wrc6-jgq8, GHSA-8r9p-f939-6h3c, GHSA-mrwp-f3q8-3g9p     |
| `hono`                                        | `4.13.26` | GHSA-3gg2-335m-rxc6, GHSA-fchq-xxfc-3c5m, GHSA-4m76-xfj5-7975,    |
|                                               |           | GHSA-h7mg-cq63-vhpq, GHSA-46wx-v44x-9hh2, GHSA-4h7h-rv7c-7m2v     |
| `i18next`                                     | `26.3.4`  | GHSA-6jcc-5g8w-32mx                                               |
| `metro>image-size`                            | `2.0.4`   | GHSA-5p2g-fcmc-qvqq, GHSA-w3rx-r6r6-pgpr                          |
| `shell-quote`                                 | `1.12.0`  | GHSA-pqg4-j6r4-53mv (critical), GHSA-395f-4hp3-45gv               |
| `socket.io-parser`                            | `4.2.7`   | GHSA-2m8v-j782-fhvr                                               |
| `stream-json`                                 | `3.7.0`   | GHSA-jj87-hc4r-jwfw and the previously reported stream-json GHSAs |
| `@stellar/freighter-api>semver`               | `7.8.6`   | GHSA-rfgr-cjwv-66j6                                               |
| `@stellar/stellar-sdk>toml`                   | `5.0.1`   | GHSA-4qx8-w7c3-pj3p, GHSA-9j65-hcg3-gc64, GHSA-9qmh-m7c6-f92p,    |
|                                               |           | GHSA-h895-cgqg-jf52                                               |
| `uuid`                                        | `11.1.1`  | GHSA-w5hq-g745-h8pq                                               |
| `ws`                                          | `8.23.0`  | GHSA-37g9-w4hg-h9qr                                               |
| `react-native>ws`, `jayson>ws`, `metro>ws`    | `7.5.14`  | GHSA-37g9-w4hg-h9qr                                               |
| `engine.io-client>ws`, `ethers>ws`, `viem>ws` | `8.23.0`  | GHSA-37g9-w4hg-h9qr                                               |
| `react-router`                                | `7.18.5`  | GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj                          |
| `terser`                                      | `5.51.3`  | GHSA-6jpm-p5cq-9q44                                               |
| `valibot`                                     | `1.4.2`   | GHSA-5qjj-4xww-7phc                                               |
| `zod`                                         | `4.6.6`   | GHSA-mrhx-c7xc-m3w5                                               |
| `@babel/core`                                 | `7.29.6`  | GHSA-4x5r-pxfx-6jf8                                               |
| `@babel/core>semver`                          | `6.3.2`   | GHSA-rfgr-cjwv-66j6                                               |
| `react-native>semver`                         | `7.8.6`   | GHSA-rfgr-cjwv-66j6                                               |

Overrides that cross a declared major range are scoped to the path that needs
them (or forced globally where the advisory affects every installed major), so
they cannot silently change an unrelated consumer. The major-crossing overrides
are:

- **`ws` stays on the major each consumer declares.** The `^7` consumers
  (`jayson`, `metro`, `react-native`, `@react-native/dev-middleware`,
  `react-devtools-core`, `@walletconnect/jsonrpc-ws-connection`) resolve to the
  patched `7.5.14`; the `ws` 8 consumers resolve `8.23.0`.
- **`toml` 5, `zod` 4, `uuid` 11, `stream-json` 3.7, `css-what` 8 and
  `i18next` 26 have no patched release inside the major their consumers
  declare.** They are forced with `pnpm.overrides` (`@stellar/stellar-sdk>toml`,
  global `zod`/`uuid`/`stream-json`/`css-what`, and direct `i18next`). The
  compatibility test asserts the consumers still load their APIs: jayson and
  rpc-websockets keep working `uuid`/`stream-json` exports,
  `@vanilla-extract/css` keeps `css-what`'s `parse`/`stringify`, i18next still
  creates an instance, wagmi still gets `zod.object`, and the React
  Native/Metro toolchain still resolves `cross-spawn` 7.1.1, `semver` 7.8.6
  (and `@babel/core`'s `semver` 6.3.2), and `react-router` 7.18.5.
- **`@babel/core` and `hono` stay within majors 7/4** at their patched patch
  versions; `semver` stays on the major each consumer declares (7.8.6 for the
  `^7` consumers, 6.3.2 for `@babel/core`).

The `toml` override is safe because `@stellar/stellar-sdk` only uses `toml`
inside `StellarToml.Resolver`, which the demo never calls (`@stellar/stellar-sdk`
is used for `rpc`, `xdr`, `Address` and transaction building only). The
compatibility test asserts that the installed `toml` 5 still parses a valid
`stellar.toml` and still throws on malformed input. Likewise,
`scripts/dependency-compatibility.test.mjs` sizes a real PNG through the
`image-size` version `metro` resolves, confirms the `ws` 7 consumers still
receive a constructable `ws` 7 module and the `ws` 8 consumers receive 8.23.0,
and exercises the `uuid`, `stream-json`, `css-what`, `i18next`, `zod`, `semver`,
`cross-spawn` and `react-router` versions above.

## Accepted findings

Everything below is transitive, has no patched release, and would require an
upstream release that does not exist. It is accepted with an owner and an
expiry; re-check on or before the expiry.

| Package    | Severity | Advisory            | Dependency path                                                                                       | Owner                          | Expiry     |
| ---------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------ | ---------- |
| `elliptic` | low      | GHSA-848j-6mx2-7j84 | `@ckb-ccc/ccc` → `@ckb-ccc/eip6963` → `@ckb-ccc/core` → `@joyid/ckb` → `@nervosnetwork/ckb-sdk-utils` | `@wraith-protocol/maintainers` | 2027-01-15 |

Notes:

- `elliptic` is used by the CKB wallet adapter's signer utilities. It is a
  low-severity cryptographic implementation issue; there is no upstream patched
  release. This entry should be removed as soon as one is published.
- The previously accepted `braces`, `uuid`, `valibot`,
  `decode-uri-component`, `stream-json` and `@babel/core` findings are no
  longer present; the overrides above remediated them. This table should be
  empty except for entries like the one above.

## CI gate

`.github/workflows/ci.yml` runs `pnpm audit:gate` on every push and pull request
to `main`/`develop`. The gate lives in `scripts/audit-gate.mjs` and enforces the
baseline:

- **critical ≤ 0** — a new critical finding always fails CI.
- **high ≤ 0** — the tree has no high findings; a new high fails CI unless an
  exception with owner + expiry is added to the table above.

Moderate and low findings do not fail the gate, but they are tracked in
[Accepted findings](#accepted-findings) and reviewed on the cadence below.

Raising either baseline requires a matching entry (owner + expiry) in the table
above.

The gate also fails when `pnpm audit` itself does not succeed: a registry error,
non-JSON output, or a payload without `metadata.vulnerabilities` is treated as
a failing audit rather than an audit with no findings.

## Review cadence

Re-run `pnpm audit:prod` on or before each expiry date, upgrade where a patched
release now exists, and remove the corresponding override/exception.
