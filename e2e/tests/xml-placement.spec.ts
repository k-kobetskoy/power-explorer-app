import { loadQuery, nodeRow, toast, treeRow } from '../support/builder';
import { editorText, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const valid = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

test.describe('PER-71 an element must sit under a parent that FetchXML allows', () => {
  test('a condition right under entity cancels Parse, underlines the tag and leaves the tree as it was', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await loadQuery(app, window, '<fetch><entity name="systemuser"><condition attribute="fullname" operator="eq" value="x"/></entity></fetch>');

    await expect(toast(window).first()).toContainText(/Parse cancelled/);
    await expect(treeRow(window, 'Top:5')).toBeVisible();
    await expect(nodeRow(window, 'condition')).toHaveCount(0);
    await expect(window.locator('.cm-lintRange-error')).toHaveText('condition');
  });

  test('a second entity cancels Parse and the second tag is underlined', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await loadQuery(app, window,
      '<fetch><entity name="systemuser"><attribute name="fullname"/></entity><entity name="account"><attribute name="name"/></entity></fetch>');

    await expect(toast(window).first()).toContainText(/Parse cancelled/);
    await expect(treeRow(window, 'account')).toHaveCount(0);
    await expect(window.locator('.cm-lintRange-error')).toHaveCount(1);
    await window.locator('.cm-lintRange-error').hover();
    await expect(window.locator('.cm-tooltip-lint')).toContainText('only one <entity> is allowed');
  });

  test('a nested filter and a link-entity inside a filter pass Parse and survive tree, XML, tree', async ({ app, window }) => {
    // In the order the tree renders its children: condition, link-entity, filter
    const xml =
      '<fetch top="5"><entity name="account"><attribute name="name"/>' +
      '<filter type="or"><condition attribute="name" operator="eq" value="a"/>' +
      '<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="any" alias="c">' +
      '<filter><condition attribute="lastname" operator="eq" value="x"/></filter></link-entity>' +
      '<filter><condition attribute="name" operator="eq" value="b"/></filter>' +
      '</filter></entity></fetch>';
    await loadQuery(app, window, xml);

    await expect(toast(window)).toHaveCount(0);
    await expect(treeRow(window, 'lastname')).toBeVisible();
    await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(xml));
    const treeBefore = await window.locator('.tree-row').allInnerTexts();

    await setEditorText(app, window, await editorText(window));
    await window.getByRole('button', { name: 'Parse' }).click();

    await expect(toast(window)).toHaveCount(0);
    expect(await window.locator('.tree-row').allInnerTexts()).toEqual(treeBefore);
    await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(xml));
  });
});
