import { test, expect } from './fixtures';
import { STELLAR_SIGNATURE_HEX } from './fixtures';

const VAULT_DEPOSIT = { amount: '250', unlockLedger: 100, refundWindow: 100 };

async function openVault(
  page: import('@playwright/test').Page,
  wallet: { mock: (config: unknown) => Promise<void> },
  vault: Record<string, unknown>,
) {
  await wallet.mock({ stellar: { signature: STELLAR_SIGNATURE_HEX }, vault });
  await page.goto('/vault');
  await page.getByLabel('Chain').selectOption('stellar');

  const disconnect = page.getByLabel('Disconnect Stellar wallet');
  const connect = page.getByRole('button', { name: 'Connect Freighter' });
  await expect(disconnect.or(connect)).toBeVisible({ timeout: 20000 });
  if (await disconnect.isVisible().catch(() => false)) {
    // The app may auto-connect on mount.
  } else {
    await connect.click({ timeout: 30000 }).catch(() => {});
  }
  await expect(page.getByLabel('Disconnect Stellar wallet')).toBeVisible({ timeout: 20000 });

  await page.getByRole('button', { name: 'Claim', exact: true }).click();
  const derive = page.getByRole('button', { name: 'Derive Keys' });
  if (await derive.isVisible().catch(() => false)) await derive.click();
  // The claim view is ready either after deriving or when keys already exist.
  await expect(page.getByRole('button', { name: 'Load Claimable Deposits' })).toBeVisible({
    timeout: 20000,
  });
}

test.describe('Wave 12 wallet matrix — Stellar vault', () => {
  test('vault: claims an unlocked deposit', async ({ page, wallet }) => {
    await openVault(page, wallet, {
      currentLedger: 150,
      deposit: VAULT_DEPOSIT,
    });

    await page.getByRole('button', { name: 'Load Claimable Deposits' }).click();
    await expect(page.getByText('Claimable').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/250 XLM/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Claim', exact: true }).last().click();
    await expect(page.getByText('Claim Successful')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('mock_vault_tx_hash')).toBeVisible();
  });

  test('vault: surfaces a claim simulation failure', async ({ page, wallet }) => {
    await openVault(page, wallet, {
      currentLedger: 150,
      deposit: VAULT_DEPOSIT,
      claimSimulationError: 'Claim simulation failed',
    });

    await page.getByRole('button', { name: 'Load Claimable Deposits' }).click();
    await expect(page.getByText(/250 XLM/).first()).toBeVisible({ timeout: 20000 });

    await page.getByRole('button', { name: 'Claim', exact: true }).last().click();
    await expect(page.getByText('Claim simulation failed')).toBeVisible({ timeout: 20000 });
    // The deposit must survive a failed claim so the user can retry.
    await expect(page.getByText(/250 XLM/).first()).toBeVisible();
  });

  test('vault: refunds an expired deposit', async ({ page, wallet }) => {
    await openVault(page, wallet, {
      currentLedger: 250,
      deposit: VAULT_DEPOSIT,
    });

    await page.getByRole('button', { name: 'Status', exact: true }).click();
    await expect(page.getByText(/250 XLM/).first()).toBeVisible({ timeout: 20000 });

    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await expect(page.getByText('Transaction Confirmed')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('mock_vault_tx_hash')).toBeVisible();
  });

  test('vault: surfaces a refund simulation failure', async ({ page, wallet }) => {
    await openVault(page, wallet, {
      currentLedger: 250,
      deposit: VAULT_DEPOSIT,
      refundSimulationError: 'Refund simulation failed',
    });

    await page.getByRole('button', { name: 'Status', exact: true }).click();
    await expect(page.getByText(/250 XLM/).first()).toBeVisible({ timeout: 20000 });

    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await expect(page.getByText('Refund simulation failed')).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('button', { name: 'Refund', exact: true })).toBeVisible();
  });
});
