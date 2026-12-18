import { editorText, parse, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

test('FetchXML pasted into the editor is parsed into the tree and rendered back', async ({ app, window }) => {
  await setEditorText(app, window, '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
  await parse(window);

  await expect(window.locator('.tree-row', { hasText: 'systemuser' })).toBeVisible();
  await expect(window.locator('.tree-row', { hasText: 'fullname' })).toBeVisible();

  const rendered = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
  await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(rendered));
});
