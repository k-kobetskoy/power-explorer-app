import { expect, test } from '../support/fixtures';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('the app is connected to the sandbox', async ({ window, sandbox }) => {
  const toolbar = window.locator('app-connections');
  await expect(toolbar.locator('.env-name')).not.toHaveText('Select Environment');

  await toolbar.locator('a.envName').click();

  const recent = window.getByRole('region', { name: 'Recent environments' });
  await expect(recent).toContainText(new RegExp(sandbox.policy.environmentOrigins.map(escapeRegExp).join('|')));
  await expect(recent).toContainText('Active');
});
