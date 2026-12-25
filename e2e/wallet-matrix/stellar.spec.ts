import { test, expect } from './fixtures';
import {
  buildStellarIncoming,
  deriveStellarKeys,
  STELLAR_ADDRESS,
  STELLAR_SENDER_RECIPIENT_META,
  STELLAR_SIGNATURE_HEX,
} from './fixtures';

const INCOMING = buildStellarIncoming(deriveStellarKeys(STELLAR_SIGNATURE_HEX));
// StellarLink renders addresses truncated in the UI; assert the visible form.
const INCOMING_DISPLAY = new RegExp(
  `${INCOMING.stealthAddress.slice(0, 12)}\\.\\.\\.${INCOMING.stealthAddress.slice(-12)}`,
);

async function selectStellar(page: import('@playwright/test').Page) {
  await page.getByLabel('Chain').selectOption('stellar');
}

async function connectFreighter(page: import('@playwright/test').Page) {
  // The app may auto-connect on mount; wait for either the connected state or
  // the connect entry point so a re-render cannot detach a stale button.
  const disconnect = page.getByLabel('Disconnect Stellar wallet');
  const connect = page.getByRole('button', { name: 'Connect Freighter' });
  await expect(disconnect.or(connect)).toBeVisible({ timeout: 20000 });
  if (await disconnect.isVisible().catch(() => false)) return;
  // Auto-connect can replace the button while the click is in flight; ignore a
  // detached click and wait for the resulting connected state.
  await connect.click({ timeout: 30000 }).catch(() => {});
  await expect(page.getByLabel('Disconnect Stellar wallet')).toBeVisible({ timeout: 20000 });
}

async function ensureDerived(page: import('@playwright/test').Page) {
  const derive = page.getByRole('button', { name: 'Derive Keys' });
  if (await derive.isVisible().catch(() => false)) await derive.click();
  await expect(page.getByText('Your Stealth Meta-Address')).toBeVisible();
}

async function fillSendForm(
  page: import('@playwright/test').Page,
  recipient: string,
  amount: string,
) {
  await page.getByPlaceholder('st:xlm:...').fill(recipient);
  await page.getByPlaceholder('0.0').fill(amount);
  // The form delays the balance lookup by 500ms and only enables the submit
  // path once the sender balance has resolved.
  await page.waitForTimeout(1400);
}

test.describe('Wave 12 wallet matrix — Stellar', () => {
  test('wallet: connects and shows the send form', async ({ page, wallet }) => {
    await wallet.mock({ stellar: { disconnected: true, signature: STELLAR_SIGNATURE_HEX } });
    await page.goto('/send');
    await selectStellar(page);

    await expect(
      page.getByText('Connect your Freighter wallet to send stealth payments on Stellar.'),
    ).toBeVisible();
    await connectFreighter(page);

    await expect(page.getByPlaceholder('st:xlm:...')).toBeVisible();
    await expect(page.getByPlaceholder('0.0')).toBeVisible();
  });

  test('wallet: disconnects cleanly', async ({ page, wallet }) => {
    await wallet.mock({ stellar: { signature: STELLAR_SIGNATURE_HEX } });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await page.getByLabel('Disconnect Stellar wallet').click();
    await expect(page.getByRole('button', { name: 'Connect Freighter' })).toBeVisible();
    await expect(page.getByLabel('Recipient Meta-Address')).not.toBeVisible();
  });

  test('wallet: surfaces a rejected connection', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        disconnected: true,
        connectError: 'User rejected connection',
        signature: STELLAR_SIGNATURE_HEX,
      },
    });
    await page.goto('/send');
    await selectStellar(page);

    await page.getByRole('button', { name: 'Connect Freighter' }).click();
    await expect(page.getByText('User rejected connection')).toBeVisible();
    await expect(page.getByLabel('Recipient Meta-Address')).not.toBeVisible();
  });

  test('wallet: reports a missing provider', async ({ page, wallet }) => {
    await wallet.mock({ noWallet: true });
    await page.goto('/send');
    await selectStellar(page);

    await page.getByRole('button', { name: 'Connect Freighter' }).click();
    await expect(
      page.getByText('Freighter wallet not found. Please install the Freighter browser extension.'),
    ).toBeVisible();
  });

  test('wallet: reports a provider signing error', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        signMessageError: 'User rejected signature',
      },
    });
    await page.goto('/receive');
    await selectStellar(page);
    await expect(page.getByLabel('Disconnect Stellar wallet')).toBeVisible();
    const derive = page.getByRole('button', { name: 'Derive Keys' });
    try {
      await derive.waitFor({ state: 'visible', timeout: 3000 });
      await derive.click();
    } catch {
      // The page may auto-derive on connect; the error should then be visible.
    }
    await expect(page.getByText('User rejected signature')).toBeVisible();
  });

  test('wallet: reports a network mismatch', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        passphrase: 'Wrong Network ; Passphrase',
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await expect(page.getByLabel('Disconnect Stellar wallet')).toBeVisible();

    await page.getByPlaceholder('st:xlm:...').fill(STELLAR_SENDER_RECIPIENT_META);
    await page.getByPlaceholder('0.0').fill('10');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText('Network Mismatch')).toBeVisible();
    await expect(page.getByText(/Open Freighter and switch its network/)).toBeVisible();
  });

  test('transaction: sends to a new stealth account (create account)', async ({ page, wallet }) => {
    const txHash = 'tx_create_account_success';
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        send: { stealthAccountExists: false, txSuccess: true, txHash },
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await fillSendForm(page, STELLAR_SENDER_RECIPIENT_META, '50');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText('Transfer Complete')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(txHash)).toBeVisible();
  });

  test('transaction: sends to an existing stealth account (payment)', async ({ page, wallet }) => {
    const txHash = 'tx_payment_success';
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        send: { stealthAccountExists: true, txSuccess: true, txHash },
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await fillSendForm(page, STELLAR_SENDER_RECIPIENT_META, '5');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText('Transfer Complete')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(txHash)).toBeVisible();
  });

  test('transaction: surfaces a wallet rejection before submission', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        signTransactionError: 'User rejected transaction signing',
        send: { txSuccess: true, txHash: 'should_not_submit' },
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await fillSendForm(page, STELLAR_SENDER_RECIPIENT_META, '10');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText('User rejected transaction signing')).toBeVisible();
    await expect(page.getByText('Transfer Complete')).not.toBeVisible();
  });

  test('transaction: surfaces a failed submission', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        send: { txSuccess: false, txHash: 'should_not_submit' },
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await fillSendForm(page, STELLAR_SENDER_RECIPIENT_META, '10');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByRole('alert')).toContainText('tx_failed');
    await expect(page.getByTestId('offline-queue-entry').getByText('Needs review')).toBeVisible();
    await expect(page.getByText('Transfer Complete')).not.toBeVisible();
  });

  test('transaction: shows pending while submitting, then completes', async ({ page, wallet }) => {
    const txHash = 'tx_pending_success';
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        send: { txSuccess: true, txHash, postDelayMs: 2500 },
      },
    });
    await page.goto('/send');
    await selectStellar(page);
    await connectFreighter(page);

    await fillSendForm(page, STELLAR_SENDER_RECIPIENT_META, '10');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    // The app is signed and awaiting Horizon confirmation.
    await expect(page.getByRole('button', { name: 'Confirm in Wallet' })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText('Transfer Complete')).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(txHash)).toBeVisible();
  });

  test('receive: scans a deterministic incoming payment and withdraws it', async ({
    page,
    wallet,
  }) => {
    const withdrawHash = 'tx_withdraw_success';
    await wallet.mock({
      stellar: {
        address: STELLAR_ADDRESS,
        signature: STELLAR_SIGNATURE_HEX,
        receive: { amount: '250' },
        send: { txSuccess: true, txHash: withdrawHash },
      },
    });
    await page.goto('/receive');
    await selectStellar(page);
    await connectFreighter(page);
    await ensureDerived(page);

    await page.getByRole('button', { name: 'Scan for Payments' }).click();
    await expect(page.getByText(INCOMING_DISPLAY).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('250 XLM').first()).toBeVisible();

    await page.getByPlaceholder('Destination address (G...)').first().fill(STELLAR_ADDRESS);
    await page.getByRole('button', { name: 'Withdraw' }).first().click();

    await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(withdrawHash).first()).toBeVisible();
  });

  test('receive: surfaces a failed withdrawal submission', async ({ page, wallet }) => {
    await wallet.mock({
      stellar: {
        signature: STELLAR_SIGNATURE_HEX,
        receive: { amount: '250' },
        send: { txSuccess: false },
      },
    });
    await page.goto('/receive');
    await selectStellar(page);
    await connectFreighter(page);
    await ensureDerived(page);

    await page.getByRole('button', { name: 'Scan for Payments' }).click();
    await expect(page.getByText(INCOMING_DISPLAY).first()).toBeVisible({ timeout: 10000 });

    await page.getByPlaceholder('Destination address (G...)').first().fill(STELLAR_ADDRESS);
    await page.getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(page.getByText('tx_failed').first()).toBeVisible();
    await expect(page.getByText(/Withdrawn/).first()).not.toBeVisible();
  });

  test('receive: reports an empty inbox when no announcements match', async ({ page, wallet }) => {
    await wallet.mock({ stellar: { signature: STELLAR_SIGNATURE_HEX } });
    await page.goto('/receive');
    await selectStellar(page);
    await connectFreighter(page);
    await ensureDerived(page);

    await page.getByRole('button', { name: 'Scan for Payments' }).click();
    await expect(page.getByText('No transfers yet')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/When someone sends you a stealth payment/)).toBeVisible();
  });
});
