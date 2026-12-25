import { test, expect } from './fixtures';
import { EVM_ADDRESS, EVM_RECIPIENT_META_ADDRESS, buildEvmAnnouncement } from './fixtures';

const RECIPIENT_PLACEHOLDER = 'st:eth:0x... or name.wraith';
const DESTINATION_PLACEHOLDER = 'Destination address (0x...)';

async function connectEvm(page: import('@playwright/test').Page) {
  const account = page.getByRole('button', { name: /0x11|1111/ }).first();
  const connectButton = page.getByRole('button', { name: 'Connect Wallet' });
  // The app may auto-connect to the injected wallet on mount; wait for either
  // the connected account button or the connect entry point before acting.
  await expect(account.or(connectButton)).toBeVisible({ timeout: 20000 });
  if (await account.isVisible().catch(() => false)) return;
  await connectButton.click();
  const browserWallet = page.getByRole('button', { name: 'Browser Wallet' });
  await expect(browserWallet).toBeVisible({ timeout: 10000 });
  await expect(browserWallet).toBeEnabled({ timeout: 10000 });
  await browserWallet.click();
  await expect(account).toBeVisible({ timeout: 20000 });
}

async function disconnectEvm(page: import('@playwright/test').Page) {
  const accountButton = page
    .getByRole('button')
    .filter({ hasText: /0x11|1111/ })
    .first();
  if (await accountButton.isVisible().catch(() => false)) await accountButton.click();
  const disconnect = page.getByRole('button', { name: /disconnect/i });
  if (await disconnect.isVisible().catch(() => false)) await disconnect.click();
  await expect(page.getByPlaceholder(RECIPIENT_PLACEHOLDER)).not.toBeVisible({ timeout: 10000 });
}

async function ensureDerived(page: import('@playwright/test').Page) {
  const derive = page.getByRole('button', { name: 'Derive Keys' });
  if (await derive.isVisible().catch(() => false)) await derive.click();
  await expect(page.getByText('Your Stealth Meta-Address')).toBeVisible({ timeout: 20000 });
}

test.describe('Wave 12 wallet matrix — Horizen (EVM)', () => {
  test('wallet: connects and shows the send form', async ({ page, wallet }) => {
    await wallet.mock({ evm: {} });
    await page.goto('/send');
    await connectEvm(page);
    await expect(page.getByText('HORIZEN TESTNET / ETH')).toBeVisible();
    await expect(page.getByPlaceholder(RECIPIENT_PLACEHOLDER)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send Privately' })).toBeVisible();
  });

  test('wallet: disconnects cleanly', async ({ page, wallet }) => {
    await wallet.mock({ evm: {} });
    await page.goto('/send');
    await connectEvm(page);
    await disconnectEvm(page);
    await expect(page.getByRole('button', { name: 'Connect Wallet' })).toBeVisible();
  });

  test('wallet: surfaces a rejected connection', async ({ page, wallet }) => {
    await wallet.mock({ evm: { connectError: 'User rejected connection' } });
    await page.goto('/send');
    await expect(page.getByPlaceholder(RECIPIENT_PLACEHOLDER)).not.toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Connect Wallet' })).toBeVisible();
  });

  test('wallet: reports a provider signing error', async ({ page, wallet }) => {
    await wallet.mock({ evm: { signError: 'User rejected signature' } });
    await page.goto('/receive');
    await connectEvm(page);
    const derive = page.getByRole('button', { name: 'Derive Keys' });
    await expect(derive).toBeVisible({ timeout: 10000 });
    await derive.click();
    await expect(page.getByText('User rejected signature')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Your Stealth Meta-Address')).not.toBeVisible();
  });

  test('transaction: sends to a stealth address', async ({ page, wallet }) => {
    const txHash = `0x${'ab'.repeat(32)}`;
    await wallet.mock({ evm: { sendMode: 'success', sendHash: txHash } });
    await page.goto('/send');
    await connectEvm(page);
    await page.getByPlaceholder(RECIPIENT_PLACEHOLDER).fill(EVM_RECIPIENT_META_ADDRESS);
    await page.getByPlaceholder('0.0').fill('0.01');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText('Transfer Complete')).toBeVisible({ timeout: 20000 });
    const stealthAddress = page.locator('a[href*="explorer"]').first();
    await expect(stealthAddress).toBeVisible({ timeout: 10000 });
    const addressText = (await stealthAddress.innerText()).trim();
    expect(addressText).toMatch(/^0x[a-fA-F0-9]{40}$/);
    await expect(page.getByText(txHash)).toBeVisible();
  });

  test('transaction: surfaces a rejected submission', async ({ page, wallet }) => {
    await wallet.mock({ evm: { sendMode: 'reject', sendHash: '0x' + 'cd'.repeat(32) } });
    await page.goto('/send');
    await connectEvm(page);
    await page.getByPlaceholder(RECIPIENT_PLACEHOLDER).fill(EVM_RECIPIENT_META_ADDRESS);
    await page.getByPlaceholder('0.0').fill('0.01');
    await page.getByRole('button', { name: 'Send Privately' }).click();

    await expect(page.getByText(/User rejected|rejected/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Transfer Complete')).not.toBeVisible();
  });

  test('receive: scans a deterministic incoming payment and withdraws it', async ({
    page,
    wallet,
  }) => {
    const withdrawHash = `0x${'ef'.repeat(32)}`;
    const announcement = buildEvmAnnouncement();
    await wallet.mock({
      evm: {
        balance: '0x339d3f6e3543387000',
        announcements: [announcement],
        sendMode: 'success',
        sendHash: withdrawHash,
      },
    });
    await page.goto('/receive');
    await connectEvm(page);
    await ensureDerived(page);
    await page.getByRole('button', { name: 'Scan for Payments' }).click();
    const incoming = page.getByText(announcement.stealthAddress);
    await expect(incoming.first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/ETH/).last()).toBeVisible();

    await page.getByPlaceholder(DESTINATION_PLACEHOLDER).fill(EVM_ADDRESS);
    await page.getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(withdrawHash.slice(0, 14)).first()).toBeVisible();
  });

  test('receive: reports an empty inbox when no announcements match', async ({ page, wallet }) => {
    await wallet.mock({ evm: {} });
    await page.goto('/receive');
    await connectEvm(page);
    await ensureDerived(page);
    await page.getByRole('button', { name: 'Scan for Payments' }).click();
    await expect(page.getByText('No transfers found')).toBeVisible({ timeout: 20000 });
  });
});
