import { expect, test } from '../support/fixtures';

test.describe('PER-264 the About window', () => {
  test('it opens from the application menu with the new text and without the old one', async ({ window }) => {
    await window.getByRole('button', { name: 'Application menu' }).click();
    await window.getByRole('menuitem', { name: 'About' }).click();
    const dialog = window.getByRole('dialog');

    await expect(dialog.getByRole('heading', { name: 'Power Explorer', exact: true })).toBeVisible();
    await expect(dialog.getByText('Made by Kostiantyn Kobetskyi', { exact: true })).toBeVisible();
    await expect(dialog).not.toContainText(/Hello World|Nice to meet you|Last updated|Made with/);
  });
});
