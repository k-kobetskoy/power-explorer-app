import { parse, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';

const query = (attribute: string) =>
  `<fetch top="5"><entity name="systemuser"><attribute name="${attribute}"/></entity></fetch>`;

test('the attribute validator checks names against the metadata of the sandbox', async ({ app, window }) => {
  await setEditorText(app, window, query('pe_no_such_attribute'));
  await parse(window);

  const unknown = window.locator('.tree-row', { hasText: 'pe_no_such_attribute' });
  await expect(unknown.locator('.error-icon')).toBeVisible({ timeout: 60_000 });

  await setEditorText(app, window, query('fullname'));
  await parse(window);

  await expect(window.locator('.tree-row', { hasText: 'fullname' })).toBeVisible();
  await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
});
