import { editorText, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';

const XML = '<fetch><entity name="systemuser"/></fetch>';

test.describe('PER-127 the editor can be left with the keyboard', () => {
  test('Tab indents and keeps the focus in the editor', async ({ app, window }) => {
    await setEditorText(app, window, XML);
    await window.keyboard.press('Control+Home');

    await window.keyboard.press('Tab');

    expect(await editorText(window)).toBe(`  ${XML}`);
    await expect(window.locator('.cm-content')).toBeFocused();
  });

  test('Esc, then Tab leaves the text as it was and focuses Parse, which tells the way out', async ({ app, window }) => {
    await setEditorText(app, window, XML);
    await window.keyboard.press('Control+Home');

    await window.keyboard.press('Escape');
    await window.keyboard.press('Tab');

    expect(await editorText(window)).toBe(XML);
    const parseButton = window.getByRole('button', { name: 'Parse' });
    await expect(parseButton).toBeFocused();
    await expect(window.getByRole('tooltip')).toContainText('From the editor: Esc, then Tab.');
  });

  test('the editor describes the way out for a screen reader', async ({ window }) => {
    await expect(window.locator('.cm-content')).toHaveAttribute(
      'aria-description', 'Tab indents. To leave the editor, press Esc, then Tab.');
  });
});
