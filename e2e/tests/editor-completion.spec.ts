import { Locator, Page } from '@playwright/test';
import { toast, treeRow } from '../support/builder';
import { editorText, parse, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';

const TAIL = ' attribute="fullname"/></filter></entity></fetch>';
const HEAD = '<fetch><entity name="systemuser"><filter><condition operator=';

/** Puts the cursor `charactersIntoValue` characters after the opening quote of the operator, then opens the list. */
async function openOperatorList(window: Page, charactersIntoValue: number): Promise<void> {
  await window.locator('.cm-content').click();
  await window.keyboard.press('Control+Home');
  for (let step = 0; step < HEAD.length + 1 + charactersIntoValue; step++) {
    await window.keyboard.press('ArrowRight');
  }
  await window.keyboard.press('Control+Space');
  await expect(window.locator('.cm-tooltip-autocomplete')).toBeVisible();
}

function option(window: Page, label: string): Locator {
  return window.locator('.cm-tooltip-autocomplete .cm-completionLabel').getByText(label, { exact: true });
}

test.describe('PER-128 the editor offers the values of an attribute', () => {
  test('a value picked in empty quotes is written between them and Parse accepts it', async ({ app, window }) => {
    await setEditorText(app, window, `${HEAD}""${TAIL}`);

    await openOperatorList(window, 0);
    await option(window, 'not-null').click();

    expect(await editorText(window)).toBe(`${HEAD}"not-null"${TAIL}`);
    await parse(window);
    await expect(toast(window)).toHaveCount(0);
    await expect(treeRow(window, 'not-null')).toBeVisible();
  });

  test('a value that is already there is replaced as a whole, with the quote it had', async ({ app, window }) => {
    await setEditorText(app, window, `${HEAD}'not-null'${TAIL.replace(/"/g, "'")}`);

    // The list narrows by the text before the cursor, so "n" still offers "ne"
    await openOperatorList(window, 1);
    await option(window, 'ne').click();

    expect(await editorText(window)).toBe(`${HEAD}'ne'${TAIL.replace(/"/g, "'")}`);
  });

  test('an attribute without a fixed list gets no value list', async ({ app, window }) => {
    await setEditorText(app, window, '<fetch><entity name=""/></fetch>');
    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+Home');
    for (let step = 0; step < '<fetch><entity name='.length + 1; step++) {
      await window.keyboard.press('ArrowRight');
    }
    await window.keyboard.press('Control+Space');

    await expect(window.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  });
});
