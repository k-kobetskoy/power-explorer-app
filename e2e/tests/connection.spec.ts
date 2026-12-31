import { openEnvironmentDialog } from '../support/environments';
import { expect, test } from '../support/fixtures';
import { expectEnvironment } from '../support/tabs';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('the app is connected to the sandbox', async ({ window, sandbox }) => {
  await expectEnvironment(window);

  await openEnvironmentDialog(window);

  const recent = window.getByRole('region', { name: 'Recent environments' });
  await expect(recent).toContainText(new RegExp(sandbox.environmentOrigins.map(escapeRegExp).join('|')));
  await expect(recent).toContainText('Active');
});
