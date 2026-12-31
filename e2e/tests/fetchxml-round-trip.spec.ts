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

test.describe('PER-396 the tests fill the editor without the clipboard', () => {
  test('the text arrives as it is, over other text too, and the clipboard stays', async ({ app, window }) => {
    // The time makes the text one that the clipboard cannot hold already
    const text = [
      `<!-- ${Date.now()} -->`,
      '<fetch top="5">',
      '  <entity name="systemuser">',
      `    <attribute name='fullname' />`,
      '    <filter>',
      '      <condition attribute="fullname" operator="eq" value="a &quot;(b)&quot; [c] {d}" />',
      '    </filter>',
      '  </entity>',
      '</fetch>',
      '<!-- ( [ { " \' -->'
    ].join('\n');
    // Compared inside the app: the report must not show what the clipboard holds
    await app.evaluate(async ({ clipboard }) => { Object.assign(globalThis, { textBefore: await clipboard.readText() }); });

    await setEditorText(app, window, text);
    await expect.poll(() => editorText(window)).toBe(text);

    // Two characters more than the text that is there, both open: typing them would add their pairs
    await setEditorText(app, window, `${text}\n("`);
    await expect.poll(() => editorText(window)).toBe(`${text}\n("`);

    await setEditorText(app, window, '');
    await expect.poll(async () => (await editorText(window)).trim()).toBe('');

    const unchanged = await app.evaluate(async ({ clipboard }) =>
      await clipboard.readText() === (globalThis as unknown as { textBefore: string }).textBefore);
    expect(unchanged, 'The clipboard changed').toBe(true);
  });
});
