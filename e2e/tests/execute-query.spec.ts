import { parse, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';

test('a query on a simple entity runs against the sandbox and shows rows', async ({ app, window }) => {
  await setEditorText(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
  await parse(window);

  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();

  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
  await expect(window.locator('.footer-rows')).toContainText(/\d+ rows/);
  await expect(window.locator('.error-message')).toHaveCount(0);
});
