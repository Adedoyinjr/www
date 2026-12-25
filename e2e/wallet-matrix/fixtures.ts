import { test as base, expect, type Route } from '@playwright/test';
import { Buffer } from 'buffer';
import crypto from 'node:crypto';
import {
  Account,
  Contract,
  TransactionBuilder,
  Address,
  Asset,
  xdr,
  authorizeEntry,
  nativeToScVal,
} from '@stellar/stellar-sdk';
import {
  computeSharedSecret,
  deriveStealthKeys,
  deriveStealthPrivateScalar,
  deriveStealthPubKey,
  generateStealthAddress,
  encodeStealthMetaAddress,
  signStellarTransaction,
  hashToScalar,
} from '@wraith-protocol/sdk/chains/stellar';
import {
  deriveStealthKeys as deriveEvmKeys,
  generateStealthAddress as generateEvmStealthAddress,
  SCHEME_ID as EVM_SCHEME_ID,
} from '@wraith-protocol/sdk/chains/evm';

/**
 * Deterministic wallet/provider fixtures for the Wave 12 Playwright matrix.
 *
 * Everything the app talks to is installed before the first navigation:
 *
 *  - Freighter is replaced by `window.freighterMock`, which
 *    StellarWalletContext already prefers over the real extension.
 *  - The EVM wallet is replaced by an EIP-1193 provider on `window.ethereum`.
 *    The app's RainbowKit config includes an injected wallet, so the mock is
 *    picked up without a browser extension.
 *  - Horizon, Soroban, the Horizen RPC, the Goldsky announcement subgraph and
 *    the Solana/CKB RPC endpoints are served by the in-page route handler.
 *  - Every other external request is aborted. No test can reach a public RPC,
 *    a real wallet, or an external wallet service.
 *
 * Tests configure the mock through `wallet.mock({ ... })` before `page.goto`.
 * Each test gets a fresh browser context, so no wallet or fixture state leaks.
 */

export const STELLAR_ADDRESS = 'GCDURJMLJBNVUVWXZ7UBXEIAEC4ONEWPWK6KDUUSDTUJJGXCSMBC2XHX';
export const EVM_ADDRESS = '0x1111111111111111111111111111111111111111';
export const HORIZEN_CHAIN_ID = 2651420;
export const HORIZEN_CHAIN_ID_HEX = '0x28751c';
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const VAULT_CONTRACT_ID = 'CCJLJ2QRBJAAKIG6ELNQVXLLWMKKWVN5O2FKWUETHZGMPAD4MHK7WVWL';

export const STELLAR_SENDER_RECIPIENT_META =
  'st:xlm:5a1922b5614eed2ef72ebad40abc5d014f7c27b6e1de5dc36976e9eec4cbe29e6b912a495f9f14513d54a00a7887f986d394a30a77239475caf211e8094b6cdb';

export const STELLAR_SIGNATURE_HEX = `0x${'11'.repeat(64)}`;
export const STELLAR_SIGNATURE_BASE64 = Buffer.alloc(64, 0x11).toString('base64');

/** Deterministic EVM signature produced by signing STEALTH_SIGNING_MESSAGE. */
export const EVM_SIGNATURE =
  '0xbe5c344f6f71dfab5fc7588ed9ab5aa1572a59f203eae2c4dc437726166bb0374a6652e96d57bbfa3136abbe7b8b6814c017559866632c2c3be59b0686cff15f1b';

export const EVM_META_ADDRESS =
  'st:eth:0x020f26c7b19c2969d76d4bc86862dfba4caa27c4c8bc35684c274b59043bf4160003ee86c7417a73433e9806e21009add94555328f3555ffd43feae23887a4e52021';

export const EVM_RECIPIENT_META_ADDRESS =
  'st:eth:0x02f60ea1f9cce6af0bfa164893fb9e08e64b346e1348e06aa7ebea532af400d1a6033946f08c31b2edc52dbc87d1339ac5ab130f9fd7eabaffaeecde68f5c50c0a8b';

export const EVM_RECIPIENT_STEALTH_ADDRESS = '0xe5b18Af7f9eCD99e30644a5b5D776272112C8EEc';

/**
 * Build an announcer event for the wallet derived from `signatureHex` so the
 * EVM receive page can scan it deterministically. The ephemeral key is
 * deterministic so the stealth address is stable across runs.
 */
export function buildEvmAnnouncement(
  signatureHex = EVM_SIGNATURE,
  ephemeralPrivateKey = `0x${'22'.repeat(32)}`,
) {
  const keys = deriveEvmKeys(signatureHex);
  const generated = generateEvmStealthAddress(
    keys.spendingPubKey,
    keys.viewingPubKey,
    ephemeralPrivateKey,
  );
  return {
    schemeId: String(EVM_SCHEME_ID),
    stealthAddress: generated.stealthAddress,
    caller: EVM_ADDRESS,
    ephemeralPubKey: generated.ephemeralPubKey,
    metadata: `0x${generated.viewTag.toString(16).padStart(2, '0')}`,
  };
}

// ---------------------------------------------------------------------------
// Stellar key derivation (Node side, deterministic)
// ---------------------------------------------------------------------------

export interface StellarKeys {
  spendingScalar: bigint;
  spendingPubKey: Uint8Array;
  viewingKey: Uint8Array;
  viewingPubKey: Uint8Array;
}

export function deriveStellarKeys(signatureHex: string): StellarKeys {
  const signature = new Uint8Array(
    Buffer.from(signatureHex.startsWith('0x') ? signatureHex.slice(2) : signatureHex, 'hex'),
  );
  const keys = deriveStealthKeys(signature);
  return {
    spendingScalar: keys.spendingScalar,
    spendingPubKey: keys.spendingPubKey,
    viewingKey: keys.viewingKey,
    viewingPubKey: keys.viewingPubKey,
  };
}

export interface StellarIncoming {
  stealthAddress: string;
  ephemeralPubKey: string;
  viewTag: number;
  stealthPrivateScalar: bigint;
  stealthPubKeyBytes: Uint8Array;
}

const DEFAULT_EPHEMERAL_SEED = Buffer.alloc(32, 0x22);

// Ed25519 group order, used to fold the shared-secret hash into the stealth
// scalar with the same ephemeral private-key order as generateStealthAddress.
const ED25519_L = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;

/**
 * Build the recipient-side match for an incoming payment. The announcement is
 * generated from the wallet's own keys so the scanner and the withdrawal path
 * both resolve to the same stealth account.
 */
export function buildStellarIncoming(
  keys: StellarKeys,
  ephemeralSeed = DEFAULT_EPHEMERAL_SEED,
): StellarIncoming {
  const generated = generateStealthAddress(keys.spendingPubKey, keys.viewingPubKey, ephemeralSeed);
  const ephemeral = new Uint8Array(Buffer.from(generated.ephemeralPubKey, 'hex'));
  const hashScalar = hashToScalar(computeSharedSecret(ephemeralSeed, keys.viewingPubKey));
  const stealthPubKeyBytes = deriveStealthPubKey(keys.spendingPubKey, hashScalar);
  const scalar = (keys.spendingScalar + hashScalar) % ED25519_L;
  return {
    stealthAddress: generated.stealthAddress,
    ephemeralPubKey: Buffer.from(ephemeral).toString('hex'),
    viewTag: generated.viewTag,
    stealthPrivateScalar: scalar,
    stealthPubKeyBytes,
  };
}

export interface StellarVaultDeposit {
  depositId: string;
  sender: string;
  recipient: string;
  ephemeralPubKey: string;
  metaAddress: string;
  amount: string;
  amountStroops: bigint;
  unlockLedger: number;
  refundAfter: number;
  viewTag: number;
  metadata: string;
  stealthPrivateScalar: bigint;
  stealthPubKeyBytes: Uint8Array;
}

export function buildStellarVaultDeposit(
  keys: StellarKeys,
  options: { amount: string; unlockLedger: number; refundWindow: number; ephemeralSeed?: Buffer },
): StellarVaultDeposit {
  const seed = options.ephemeralSeed ?? DEFAULT_EPHEMERAL_SEED;
  const generated = generateStealthAddress(keys.spendingPubKey, keys.viewingPubKey, seed);
  const ephemeral = new Uint8Array(Buffer.from(generated.ephemeralPubKey, 'hex'));
  const hashScalar = hashToScalar(computeSharedSecret(seed, keys.viewingPubKey));
  const stealthPubKeyBytes = deriveStealthPubKey(keys.spendingPubKey, hashScalar);
  const scalar = (keys.spendingScalar + hashScalar) % ED25519_L;
  const [whole, fraction = ''] = options.amount.split('.');
  const amountStroops = BigInt(`${whole || '0'}${fraction.padEnd(7, '0').slice(0, 7)}`);
  return {
    depositId: crypto.randomBytes(32).toString('hex'),
    sender: STELLAR_ADDRESS,
    recipient: generated.stealthAddress,
    ephemeralPubKey: Buffer.from(generated.ephemeralPubKey).toString('hex'),
    metaAddress: encodeStealthMetaAddress(keys.spendingPubKey, keys.viewingKey),
    amount: options.amount,
    amountStroops,
    unlockLedger: options.unlockLedger,
    refundAfter: options.unlockLedger + options.refundWindow,
    viewTag: generated.viewTag,
    metadata: `0x${generated.viewTag.toString(16).padStart(2, '0')}`,
    stealthPrivateScalar: scalar,
    stealthPubKeyBytes,
  };
}

export function nativeAssetId(): string {
  return Asset.native().contractId(TESTNET_PASSPHRASE);
}

// ---------------------------------------------------------------------------
// Soroban event encoding
// ---------------------------------------------------------------------------

export interface StellarAnnouncementInput {
  schemeId: number;
  stealthAddress: string;
  caller: string;
  ephemeralPubKey: Uint8Array | string;
  viewTag: number;
}

export function buildAnnouncementEvent(input: StellarAnnouncementInput) {
  const ephemeral =
    typeof input.ephemeralPubKey === 'string'
      ? Uint8Array.from(Buffer.from(input.ephemeralPubKey.replace(/^0x/, ''), 'hex'))
      : input.ephemeralPubKey;
  const schemeIdScVal = nativeToScVal(input.schemeId, { type: 'u32' });
  const stealthScVal = new Address(input.stealthAddress).toScVal();
  const valueVec = [
    new Address(input.caller).toScVal(),
    xdr.ScVal.scvBytes(Buffer.from(ephemeral)),
    xdr.ScVal.scvBytes(Buffer.from([input.viewTag])),
  ];
  return {
    topic: [
      xdr.ScVal.scvSymbol('announce').toXDR('base64'),
      schemeIdScVal.toXDR('base64'),
      stealthScVal.toXDR('base64'),
    ],
    value: xdr.ScVal.scvVec(valueVec).toXDR('base64'),
    contractId: VAULT_CONTRACT_ID,
    ledger: 1000,
    txHash: 'a'.repeat(64),
  };
}

export function buildVaultDepositEvent(deposit: StellarVaultDeposit) {
  const depositIdSc = xdr.ScVal.scvBytes(Buffer.from(deposit.depositId, 'hex'));
  const amount = BigInt(deposit.amountStroops);
  const valueVec = [
    new Address(deposit.sender).toScVal(),
    xdr.ScVal.scvI128(
      new xdr.Int128Parts({
        hi: amount >> 64n,
        lo: amount & ((1n << 64n) - 1n),
      }),
    ),
    new Address(nativeAssetId()).toScVal(),
    nativeToScVal(deposit.unlockLedger, { type: 'u32' }),
  ];
  return {
    topic: [xdr.ScVal.scvSymbol('deposit').toXDR('base64'), depositIdSc.toXDR('base64')],
    value: xdr.ScVal.scvVec(valueVec).toXDR('base64'),
    contractId: VAULT_CONTRACT_ID,
    ledger: 1000,
    txHash: 'c'.repeat(64),
  };
}

export function buildVaultEvent(
  name: 'claim' | 'refund',
  depositId: string,
  counterparty: string,
  amountStroops: bigint,
) {
  const depositIdSc = xdr.ScVal.scvBytes(Buffer.from(depositId, 'hex'));
  const valueVec = [
    new Address(counterparty).toScVal(),
    xdr.ScVal.scvI128(
      new xdr.Int128Parts({
        hi: amountStroops >> 64n,
        lo: amountStroops & ((1n << 64n) - 1n),
      }),
    ),
  ];
  return {
    topic: [xdr.ScVal.scvSymbol(name).toXDR('base64'), depositIdSc.toXDR('base64')],
    value: xdr.ScVal.scvVec(valueVec).toXDR('base64'),
    contractId: VAULT_CONTRACT_ID,
    ledger: 1001,
    txHash: 'b'.repeat(64),
  };
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface StellarMockConfig {
  address?: string;
  disconnected?: boolean;
  connectError?: string;
  signature?: string;
  signMessageError?: string;
  signTransactionError?: string;
  passphrase?: string;
  receive?: { amount?: string; auto?: boolean };
  send?: {
    stealthAccountExists?: boolean;
    txSuccess?: boolean;
    txHash?: string;
    postStatus?: number;
    postBody?: unknown;
    postDelayMs?: number;
  };
}

export interface EvmMockConfig {
  address?: string;
  connectError?: string;
  signError?: string;
  signature?: string;
  sendMode?: 'success' | 'reject' | 'fail-receipt' | 'pending';
  sendHash?: string;
  receiptDelayMs?: number;
  balance?: string;
  announcements?: Array<{
    schemeId: string;
    stealthAddress: string;
    caller: string;
    ephemeralPubKey: string;
    metadata: string;
  }>;
}

export interface VaultMockConfig {
  currentLedger: number;
  deposit: {
    amount: string;
    unlockLedger: number;
    refundWindow: number;
  };
  claimSimulationError?: string;
  refundSimulationError?: string;
  submitError?: string;
  pollStatus?: 'SUCCESS' | 'FAILED';
  rejectSignature?: boolean;
  terminalAfterAction?: 'claim' | 'refund' | false;
}

export interface MatrixConfig {
  stellar?: StellarMockConfig;
  evm?: EvmMockConfig;
  vault?: VaultMockConfig;
  incoming?: StellarIncoming;
  /** If true, do not install any wallet mock (missing provider case). */
  noWallet?: boolean;
}

// ---------------------------------------------------------------------------
// In-page provider mocks
// ---------------------------------------------------------------------------

const STELLAR_INIT = (cfg: Record<string, unknown>) => {
  const state = {
    connected: cfg.connected === true,
    installed: true,
    address: cfg.address ?? STELLAR_ADDRESS,
    passphrase: cfg.passphrase ?? TESTNET_PASSPHRASE,
    signature: cfg.signature ?? STELLAR_SIGNATURE_BASE64,
    signMessageError: cfg.signMessageError ?? '',
    signTransactionError: cfg.signTransactionError ?? '',
    connectError: cfg.connectError ?? '',
  };

  (window as any).freighterMock = {
    // The app treats "extension present" as isConnected=true and uses
    // isAllowed/requestAccess for the actual approval. Modelling them
    // separately lets the fixture express both states deterministically.
    isConnected: async () => ({ isConnected: state.installed }),
    isAllowed: async () => ({ isAllowed: state.connected }),
    getAddress: async () => ({ address: state.connected ? state.address : '' }),
    getNetworkDetails: async () => ({
      network: 'TESTNET',
      networkPassphrase: state.passphrase,
    }),
    requestAccess: async () => {
      if (state.connectError) throw new Error(state.connectError);
      state.connected = true;
      return { address: state.address };
    },
    signMessage: async () => {
      if (state.signMessageError) throw new Error(state.signMessageError);
      return { signedMessage: state.signature };
    },
    signTransaction: async (xdrString: string) => {
      if (state.signTransactionError) throw new Error(state.signTransactionError);
      return { signedTxXdr: xdrString };
    },
    WatchWalletChanges: class {
      watch(_callback: unknown) {}
      stop() {}
    },
    disconnect: async () => {
      state.connected = false;
    },
  };
};

const EVM_INIT = (cfg: Record<string, unknown>) => {
  const state = {
    address: cfg.address ?? EVM_ADDRESS,
    signature: cfg.signature ?? EVM_SIGNATURE,
    connectError: cfg.connectError ?? '',
    signError: cfg.signError ?? '',
    sendMode: cfg.sendMode ?? 'success',
    sendHash: cfg.sendHash ?? `0x${'ab'.repeat(32)}`,
    receiptStatus: cfg.receiptStatus ?? '0x1',
    balance: cfg.balance ?? '0x1bc16d674ec80000',
  };

  const receipt = (hash: string) => ({
    transactionHash: hash,
    blockHash: `0x${'cd'.repeat(32)}`,
    blockNumber: '0x1',
    status: state.receiptStatus,
    cumulativeGasUsed: '0x5208',
    gasUsed: '0x5208',
    logs: [],
  });

  const provider = {
    isMetaMask: false,
    isConnected: true,
    enable: async () => [state.address],
    request: async (request: unknown) => {
      const { method } = (
        typeof request === 'string' ? { method: request, params: [] } : request
      ) as { method: string; params?: unknown[] };

      if (method === 'eth_chainId' || method === 'net_version') {
        return method === 'eth_chainId' ? '0x28751c' : '2651420';
      }
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
        return null;
      }
      if (method === 'eth_accounts') {
        if (state.connectError) return [];
        return [state.address];
      }
      if (method === 'eth_requestAccounts') {
        if (state.connectError) throw new Error(state.connectError);
        return [state.address];
      }
      if (
        method === 'personal_sign' ||
        method === 'eth_signTypedData_v4' ||
        method === 'eth_sign'
      ) {
        if (state.signError) throw new Error(state.signError);
        return state.signature;
      }
      if (method === 'eth_sendTransaction' || method === 'eth_sendRawTransaction') {
        if (state.sendMode === 'reject') throw new Error('User rejected transaction');
        return state.sendHash;
      }
      if (method === 'eth_getTransactionReceipt') {
        if (state.sendMode === 'pending') return null;
        return receipt(state.sendHash);
      }
      if (method === 'eth_getBalance') return state.balance;
      if (method === 'eth_getTransactionCount') return '0x0';
      if (method === 'eth_estimateGas') return '0x5208';
      if (method === 'gasPrice' || method === 'eth_gasPrice') return '0x1';
      if (method === 'maxPriorityFeePerGas') return '0x1';
      if (method === 'blockNumber') return '0x1';
      if (method === 'eth_call') return '0x';
      if (method === 'eth_getCode') return '0x';
      if (method === 'eth_getLogs') return [];
      if (method === 'eth_getBlockByNumber') {
        return { number: '0x1', hash: `0x${'ef'.repeat(32)}`, transactions: [] };
      }
      throw new Error(`Unhandled provider request: ${method}`);
    },
    on: () => {},
    off: () => {},
    removeListener: () => {},
    ready: true,
  };

  (window as any).ethereum = provider;
  (window as any).eth = provider;
};

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

interface RouteContext {
  config: MatrixConfig;
  stellarIncoming?: StellarIncoming;
  vaultDeposit?: StellarVaultDeposit;
  vaultAuthEntry?: string;
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function horizonAccount(address: string, balance: string, sequence = '1') {
  return {
    id: address,
    sequence,
    balances: [{ asset_type: 'native', balance }],
    subentry_count: 0,
  };
}

async function handleHorizon(route: Route, ctx: RouteContext) {
  const url = new URL(route.request().url());
  const path = url.pathname;
  const config = ctx.config.stellar ?? {};
  const send = config.send ?? {};

  if (route.request().method() === 'POST' && path.endsWith('/transactions')) {
    if (send.postDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, send.postDelayMs));
    }
    if (send.txSuccess === false) {
      const body = send.postBody ?? {
        title: 'Transaction Failed',
        extras: { result_codes: { transaction: 'tx_failed' } },
      };
      return json(route, 400, body);
    }
    return json(route, 200, {
      hash: send.txHash ?? 'mocked_stellar_tx_hash',
      ledger: 100,
    });
  }

  const accountMatch = path.match(/\/accounts\/([^/]+)$/);
  if (accountMatch) {
    const address = decodeURIComponent(accountMatch[1]);
    if (ctx.stellarIncoming && address === ctx.stellarIncoming.stealthAddress) {
      return json(route, 200, horizonAccount(address, config.receive?.amount ?? '250'));
    }
    if (address === STELLAR_ADDRESS || address === (config.address ?? STELLAR_ADDRESS)) {
      return json(route, 200, horizonAccount(address, '10000'));
    }
    if (send.stealthAccountExists) {
      return json(route, 200, horizonAccount(address, '1000'));
    }
    return json(route, 404, { title: 'Resource Missing', status: 404 });
  }

  if (path.endsWith('/accounts')) return json(route, 200, { _links: {} });
  return route.continue();
}

function operationFunctionName(tx: unknown): string {
  const operation = (tx as any)?.operations?.[0];
  const func = operation?.func;
  const args = func?._value?._attributes;
  return args?.functionName ?? '';
}

async function handleSoroban(route: Route, ctx: RouteContext) {
  const body = route.request().postDataJSON();
  const method = body?.method;
  const id = body?.id ?? 1;

  if (method === 'getEvents') {
    const events: unknown[] = [];
    if (ctx.stellarIncoming) {
      events.push(
        buildAnnouncementEvent({
          schemeId: 1,
          stealthAddress: ctx.stellarIncoming.stealthAddress,
          caller: STELLAR_ADDRESS,
          ephemeralPubKey: ctx.stellarIncoming.ephemeralPubKey,
          viewTag: ctx.stellarIncoming.viewTag,
        }),
      );
    }
    if (ctx.vaultDeposit) {
      events.push(
        buildAnnouncementEvent({
          schemeId: 2,
          stealthAddress: ctx.vaultDeposit.recipient,
          caller: ctx.vaultDeposit.sender,
          ephemeralPubKey: ctx.vaultDeposit.ephemeralPubKey,
          viewTag: ctx.vaultDeposit.viewTag,
        }),
      );
      events.push(buildVaultDepositEvent(ctx.vaultDeposit));
    }
    return json(route, 200, { jsonrpc: '2.0', id, result: { events, latestLedger: 1000 } });
  }

  if (method === 'getLatestLedger') {
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: { sequence: String(ctx.config.vault?.currentLedger ?? 1000) },
    });
  }

  if (method === 'getAccount') {
    const address = body?.params?.[0]?.address ?? body?.params?.[0] ?? '';
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        account_id: address,
        sequence: '1',
        balances: [{ asset_type: 'native', balance: '1000000000000000000' }],
        liabilities: { native: '0' },
        last_modified_ledger: 1000,
      },
    });
  }

  return json(route, 200, { jsonrpc: '2.0', id, result: {} });
}

async function handleEvmRpc(route: Route, ctx: RouteContext) {
  const body = route.request().postDataJSON();
  const id = body?.id ?? 1;
  const method = body?.method;
  const cfg = ctx.config.evm ?? {};
  const sendMode = cfg.sendMode ?? 'success';
  const sendHash = cfg.sendHash ?? `0x${'ab'.repeat(32)}`;

  const error = (message: string) => ({ jsonrpc: '2.0', id, error: { code: 4001, message } });

  if (method === 'eth_sendRawTransaction' || method === 'eth_sendTransaction') {
    if (sendMode === 'reject') return json(route, 200, error('User rejected transaction'));
    return json(route, 200, { jsonrpc: '2.0', id, result: sendHash });
  }

  if (method === 'eth_getTransactionReceipt') {
    if (sendMode === 'pending') return json(route, 200, { jsonrpc: '2.0', id, result: null });
    const status = sendMode === 'fail-receipt' ? '0x0' : '0x1';
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        transactionHash: sendHash,
        blockHash: `0x${'cd'.repeat(32)}`,
        blockNumber: '0x1',
        status,
        cumulativeGasUsed: '0x5208',
        gasUsed: '0x5208',
        logs: [],
      },
    });
  }

  if (method === 'eth_getBalance') {
    return json(route, 200, { jsonrpc: '2.0', id, result: cfg.balance ?? '0x1bc16d674ec80000' });
  }

  if (method === 'eth_call') return json(route, 200, { jsonrpc: '2.0', id, result: '0x' });
  if (method === 'eth_getLogs') return json(route, 200, { jsonrpc: '2.0', id, result: [] });
  if (method === 'eth_estimateGas') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x5208' });
  }
  if (method === 'eth_gasPrice' || method === 'gasPrice') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x1' });
  }
  if (method === 'eth_getTransactionCount') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x0' });
  }
  if (method === 'eth_getCode') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x' });
  }
  if (method === 'eth_getBlockByNumber' || method === 'eth_getBlockByHash') {
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: { number: '0x1', hash: `0x${'ef'.repeat(32)}`, transactions: [] },
    });
  }

  if (method === 'eth_chainId' || method === 'net_version') {
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: method === 'eth_chainId' ? HORIZEN_CHAIN_ID_HEX : String(HORIZEN_CHAIN_ID),
    });
  }

  if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
    if (cfg.connectError) return json(route, 200, error(cfg.connectError));
    return json(route, 200, { jsonrpc: '2.0', id, result: [EVM_ADDRESS] });
  }

  if (method === 'personal_sign' || method === 'eth_signTypedData_v4' || method === 'eth_sign') {
    if (cfg.signError) return json(route, 200, error(cfg.signError));
    return json(route, 200, { jsonrpc: '2.0', id, result: cfg.signature ?? EVM_SIGNATURE });
  }

  if (method === 'eth_estimateGas' || method === 'eth_gasPrice' || method === 'gasPrice') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x1' });
  }

  if (method === 'eth_getTransactionCount') {
    return json(route, 200, { jsonrpc: '2.0', id, result: '0x0' });
  }

  if (method === 'eth_getCode' || method === 'eth_getBlockByNumber') {
    return json(route, 200, {
      jsonrpc: '2.0',
      id,
      result: method === 'eth_getCode' ? '0x' : null,
    });
  }

  return json(route, 200, { jsonrpc: '2.0', id, result: null });
}

async function handleSubgraph(route: Route, ctx: RouteContext) {
  return json(route, 200, { data: { announcements: ctx.config.evm?.announcements ?? [] } });
}

async function handleSolanaRpc(route: Route) {
  return json(route, 200, { jsonrpc: '2.0', id: 1, result: null });
}

async function handleCkbRpc(route: Route) {
  return json(route, 200, { jsonrpc: '2.0', id: 1, result: null });
}

// ---------------------------------------------------------------------------
// Vault in-page mock (seed + stateful get_deposit/claim/refund)
// ---------------------------------------------------------------------------

const VAULT_INIT = (cfg: Record<string, unknown>) => {
  const calls: string[] = [];
  (window as any).__vaultCalls = calls;
  const operationFunctionName = (transaction: unknown): string => {
    const operation = (transaction as any)?.operations?.[0];
    const func = operation?.func;
    const args = func?._value?._attributes;
    return args?.functionName ?? '';
  };
  (window as any).__WRAITH_CONFIG__ = {
    ...((window as any).__WRAITH_CONFIG__ ?? {}),
    stellarVaultContractId: cfg.contractId,
  };

  const deposit = cfg.deposit as
    | {
        depositId: string;
        sender: string;
        recipient: string;
        ephemeralPubKey: string;
        amount: string;
        amountStroops: string;
        unlockLedger: number;
        refundAfter: number;
        metaAddress: string;
      }
    | undefined;
  const authEntry = cfg.authEntry as string | undefined;
  let terminal: 'claim' | 'refund' | null = cfg.terminal ?? null;

  const storageKey = `wraith:stellar-vault-deposits:v1:${deposit?.sender ?? ''}`;
  if (deposit) {
    localStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          depositId: deposit.depositId,
          txHash: 'c'.repeat(64),
          sender: deposit.sender,
          recipient: deposit.recipient,
          ephemeralPubKey: deposit.ephemeralPubKey,
          metaAddress: deposit.metaAddress,
          amount: deposit.amount,
          unlockLedger: deposit.unlockLedger,
          refundAfter: deposit.refundAfter,
          createdAt: Date.now(),
        },
      ]),
    );
  }

  const depositRetval = () => ({
    sender: deposit?.sender,
    recipient: deposit?.recipient,
    amount: deposit ? BigInt(deposit.amountStroops) : 0n,
    asset: cfg.assetId,
    unlock_ledger: deposit?.unlockLedger ?? 0,
    refund_after: deposit?.refundAfter ?? 0,
    ephemeral_pub_key: deposit?.ephemeralPubKey ?? '',
  });

  (window as any).sorobanServerMock = {
    getLatestLedger: async () => ({ sequence: String(cfg.currentLedger) }),
    getAccount: async (address: string) => ({
      accountId: () => address,
      sequenceNumber: () => '1',
      incrementSequenceNumber: () => {},
    }),
    getEvents: async () => ({
      events: terminal ? [cfg.terminalEvent] : [],
    }),
    simulateTransaction: async (tx: unknown) => {
      const name = operationFunctionName(tx);
      calls.push('simulate');
      if (name === 'get_deposit') return { result: { retval: depositRetval() } };
      if (name === 'claim' && cfg.claimSimulationError) return { error: cfg.claimSimulationError };
      if (name === 'refund' && cfg.refundSimulationError)
        return { error: cfg.refundSimulationError };
      if (name === 'claim') {
        return {
          result: {
            retval: null,
            auth: [] as unknown[],
          },
          minResourceFee: '100',
        };
      }
      return { result: { retval: null }, minResourceFee: '100' };
    },
    assembleTransaction: async (tx: unknown) => {
      calls.push('assemble');
      return { build: () => tx };
    },
    sendTransaction: async (tx: unknown) => {
      calls.push('send');
      if (cfg.submitError) return { status: 'ERROR', errorResult: cfg.submitError };
      const name = operationFunctionName(tx);
      if (terminal === null) terminal = name === 'refund' ? 'refund' : 'claim';
      return { status: 'PENDING', hash: 'mock_vault_tx_hash' };
    },
    getTransaction: async () => {
      calls.push('getTransaction');
      if (cfg.pollStatus && cfg.pollStatus !== 'SUCCESS')
        return { status: cfg.pollStatus, hash: 'mock_vault_tx_hash' };
      if (terminal) return { status: 'SUCCESS', hash: 'mock_vault_tx_hash' };
      return { status: 'NOT_FOUND', hash: 'mock_vault_tx_hash' };
    },
    pollTransaction: async () => {
      calls.push('poll');
      if (cfg.pollStatus && cfg.pollStatus !== 'SUCCESS')
        return { status: cfg.pollStatus, hash: 'mock_vault_tx_hash' };
      return { status: 'SUCCESS', hash: 'mock_vault_tx_hash' };
    },
  };
};

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

type WalletFixtures = {
  wallet: {
    mock: (config: MatrixConfig) => Promise<void>;
  };
};

export const test = base.extend<WalletFixtures>({
  wallet: async ({ page }, use) => {
    const mock = async (config: MatrixConfig) => {
      const stellarSignature = config.stellar?.signature ?? STELLAR_SIGNATURE_HEX;
      const stellarSignatureBase64 = Buffer.from(
        stellarSignature.startsWith('0x') ? stellarSignature.slice(2) : stellarSignature,
        'hex',
      ).toString('base64');
      const stellarKeys = deriveStellarKeys(stellarSignature);
      const resolvedIncoming =
        config.incoming ??
        (stellarKeys && config.stellar?.receive ? buildStellarIncoming(stellarKeys) : undefined);

      const vaultDeposit =
        config.vault && stellarKeys
          ? buildStellarVaultDeposit(stellarKeys, config.vault.deposit)
          : undefined;
      const vaultAuthEntry =
        vaultDeposit && config.vault
          ? await buildVaultAuthEntry({
              vaultContractId: VAULT_CONTRACT_ID,
              depositId: vaultDeposit.depositId,
              recipient: vaultDeposit.recipient,
              stealthScalar: vaultDeposit.stealthPrivateScalar,
              stealthPubKey: vaultDeposit.stealthPubKeyBytes,
            })
          : undefined;

      if (vaultDeposit) {
        const networkId = crypto
          .createHash('sha256')
          .update(TESTNET_PASSPHRASE)
          .digest()
          .subarray(0, 8)
          .toString('hex');
        const recipientKey = `wraith:stellar-vault-recipient-deposits:${networkId}:${VAULT_CONTRACT_ID}:${vaultDeposit.sender}`;
        await page.addInitScript(
          ({ key, record }) => localStorage.setItem(key, JSON.stringify([record])),
          {
            key: recipientKey,
            record: {
              depositId: vaultDeposit.depositId,
              recipient: vaultDeposit.recipient,
              ephemeralPubKey: vaultDeposit.ephemeralPubKey,
              metadata: vaultDeposit.metadata.replace(/^0x/, ''),
              discoveredAt: Date.now(),
            },
          },
        );
      }

      if (!config.noWallet) {
        if (config.stellar) {
          await page.addInitScript(STELLAR_INIT, {
            connected: !config.stellar.disconnected,
            address: config.stellar.address ?? STELLAR_ADDRESS,
            signature: stellarSignatureBase64,
            signMessageError: config.stellar.signMessageError ?? '',
            signTransactionError: config.stellar.signTransactionError ?? '',
            passphrase: config.stellar.passphrase ?? TESTNET_PASSPHRASE,
            connectError: config.stellar.connectError ?? '',
          });
        }

        if (config.evm) {
          await page.addInitScript(EVM_INIT, {
            address: config.evm.address ?? EVM_ADDRESS,
            signature: config.evm.signature ?? EVM_SIGNATURE,
            connectError: config.evm.connectError ?? '',
            signError: config.evm.signError ?? '',
            sendMode: config.evm.sendMode ?? 'success',
            sendHash: config.evm.sendHash ?? `0x${'ab'.repeat(32)}`,
            receiptStatus: '0x1',
            balance: config.evm.balance ?? '0x1bc16d674ec80000',
          });
        }
      }

      if (resolvedIncoming) {
        await page.addInitScript(
          (incoming: Record<string, unknown>) => {
            (window as any).scanAnnouncementsMock = () => [
              {
                stealthAddress: incoming.stealthAddress,
                stealthPrivateScalar: BigInt(`0x${incoming.stealthPrivateScalarHex}`),
                stealthPubKeyBytes: Uint8Array.from(
                  (incoming.stealthPubKeyHex as string)
                    .match(/../g)
                    ?.map((byte) => parseInt(byte, 16)) ?? [],
                ),
              },
            ];
          },
          {
            stealthAddress: resolvedIncoming.stealthAddress,
            stealthPrivateScalarHex: resolvedIncoming.stealthPrivateScalar.toString(16),
            stealthPubKeyHex: Buffer.from(resolvedIncoming.stealthPubKeyBytes).toString('hex'),
          },
        );
      }

      if (vaultDeposit && config.vault) {
        const terminalEvent = config.vault.terminalAfterAction
          ? buildVaultEvent(
              config.vault.terminalAfterAction,
              vaultDeposit.depositId,
              config.vault.terminalAfterAction === 'claim'
                ? vaultDeposit.recipient
                : vaultDeposit.sender,
              vaultDeposit.amountStroops,
            )
          : undefined;
        await page.addInitScript(VAULT_INIT, {
          contractId: VAULT_CONTRACT_ID,
          currentLedger: config.vault.currentLedger,
          assetId: nativeAssetId(),
          deposit: {
            depositId: vaultDeposit.depositId,
            sender: vaultDeposit.sender,
            recipient: vaultDeposit.recipient,
            ephemeralPubKey: vaultDeposit.ephemeralPubKey,
            amount: vaultDeposit.amount,
            amountStroops: vaultDeposit.amountStroops.toString(),
            unlockLedger: vaultDeposit.unlockLedger,
            refundAfter: vaultDeposit.refundAfter,
            metaAddress: vaultDeposit.metaAddress,
          },
          authEntry: vaultAuthEntry,
          terminal: config.vault.terminalAfterAction ?? null,
          terminalEvent,
          claimSimulationError: config.vault.claimSimulationError,
          refundSimulationError: config.vault.refundSimulationError,
          submitError: config.vault.submitError,
          pollStatus: config.vault.pollStatus,
        });
      }

      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
          return route.continue();
        }

        const ctx: RouteContext = {
          config,
          stellarIncoming: resolvedIncoming,
          vaultDeposit,
          vaultAuthEntry,
        };
        if (url.hostname === 'horizon-testnet.stellar.org') return handleHorizon(route, ctx);
        if (url.hostname === 'soroban-testnet.stellar.org') return handleSoroban(route, ctx);
        if (url.hostname === 'horizen-testnet.rpc.caldera.xyz') return handleEvmRpc(route, ctx);
        if (url.hostname === 'api.goldsky.com') return handleSubgraph(route, ctx);
        if (url.hostname === 'api.devnet.solana.com') return handleSolanaRpc(route);
        if (url.hostname === 'testnet.ckb.dev') return handleCkbRpc(route);

        // Fonts, analytics, wallet modal telemetry, etc. are not needed for
        // assertions and must not reach the network.
        return route.abort();
      });
    };

    await use({ mock });
  },
});

async function buildVaultAuthEntry(options: {
  vaultContractId: string;
  depositId: string;
  recipient: string;
  stealthScalar: bigint;
  stealthPubKey: Uint8Array;
}): Promise<string> {
  const source = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  const tx = new TransactionBuilder(new Account(source, '1'), {
    fee: 100,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      new Contract(options.vaultContractId).call(
        'claim',
        xdr.ScVal.scvBytes(Buffer.from(options.depositId, 'hex')),
        new Address(options.recipient).toScVal(),
      ),
    )
    .setTimeout(30)
    .build();

  const operation = tx.operations[0];
  const args = operation.func._value._attributes;
  const authFunction = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({
      contractAddress: args.contractAddress,
      functionName: args.functionName,
      args: args.args,
    }),
  );
  const root = new xdr.SorobanAuthorizedInvocation({
    function: authFunction,
    subInvocations: [],
  });
  const credentials = xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({
      address: new Address(options.recipient).toScAddress(),
      nonce: new xdr.Int64(0),
      signatureExpirationLedger: 2000,
      signature: xdr.ScVal.scvVec([]),
    }),
  );
  const entry = new xdr.SorobanAuthorizationEntry({
    rootInvocation: root,
    credentials,
  });

  const signerKey = options.stealthPubKey;
  const signed = await authorizeEntry(
    entry,
    async (preimage) => {
      const payload = crypto.createHash('sha256').update(preimage.toXDR()).digest();
      const signature = signStellarTransaction(payload, options.stealthScalar, signerKey);
      return { signature, publicKey: options.recipient };
    },
    2000,
    TESTNET_PASSPHRASE,
  );

  return signed.toXDR('base64');
}

export { expect };
