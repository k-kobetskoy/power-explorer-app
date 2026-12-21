import { ElectronApplication, Locator, Page } from '@playwright/test';
import { toast, treeRow } from '../support/builder';
import { completionLabels, editorText, openCompletionAt, parse, setEditorText } from '../support/editor';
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
    await setEditorText(app, window, '<fetch><entity alias=""/></fetch>');
    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+Home');
    for (let step = 0; step < '<fetch><entity alias='.length + 1; step++) {
      await window.keyboard.press('ArrowRight');
    }
    await window.keyboard.press('Control+Space');

    await expect(window.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  });
});

test.describe('PER-208 the operator list leaves out an operator that Dataverse rejects', () => {
  test('not-on is not offered, its neighbours are', async ({ app, window }) => {
    await setEditorText(app, window, `${HEAD}""${TAIL}`);

    await openOperatorList(window, 0);

    await expect(option(window, 'not-null')).toBeVisible();
    await expect(option(window, 'not-under')).toBeVisible();
    await expect(option(window, 'not-on')).toHaveCount(0);
  });
});

test.describe('PER-183 the editor offers the entity and column names of the environment', () => {
  const QUERY = '<fetch top="1"><entity name="systemus"><attribute name="fulln"/>' +
    '<link-entity name="businessun" from="businessunit" to="businessunit"><attribute name="nam"/></link-entity></entity></fetch>';

  /** Opens the list with the cursor at the end of `textBefore`, which is the start of the editor text, and picks the name. */
  async function pick(window: Page, textBefore: string, name: string): Promise<void> {
    await openCompletionAt(window, textBefore.length);
    await window.locator('.cm-tooltip-autocomplete .cm-completionLabel').getByText(name, { exact: true }).first().click();
  }

  test('an entity, a column of the main entity and the columns of a link-entity are picked, then Parse accepts the query', async ({ app, window }) => {
    await setEditorText(app, window, QUERY);

    await pick(window, '<fetch top="1"><entity name="systemus', 'systemuser');
    await pick(window, '<fetch top="1"><entity name="systemuser"><attribute name="fulln', 'fullname');
    await pick(window, '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/><link-entity name="businessun', 'businessunit');
    const linkStart = '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/><link-entity name="businessunit" from="businessunit';
    await pick(window, linkStart, 'businessunitid');
    await pick(window, `${linkStart.replace('from="businessunit', 'from="businessunitid')}" to="businessunit`, 'businessunitid');
    await pick(window, '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/><link-entity name="businessunit" from="businessunitid" to="businessunitid"><attribute name="nam', 'name');

    expect(await editorText(window)).toBe(
      '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/>' +
      '<link-entity name="businessunit" from="businessunitid" to="businessunitid"><attribute name="name"/></link-entity></entity></fetch>');

    await parse(window);
    await expect(toast(window)).toHaveCount(0);
    await expect(treeRow(window, 'businessunit').first()).toBeVisible();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: 60_000 });
  });

  test('the list shows the display name next to the logical name', async ({ app, window }) => {
    await setEditorText(app, window, '<fetch top="1"><entity name="user"/></fetch>');

    await openCompletionAt(window, '<fetch top="1"><entity name="user'.length);
    const entry = window.locator('.cm-tooltip-autocomplete li', { has: window.locator('.cm-completionLabel', { hasText: /^systemuser$/ }) });
    await expect(entry.locator('.cm-completionDetail')).not.toHaveText('');
  });

  test('an entityname that refers to nothing gets no column list', async ({ app, window }) => {
    const text = '<fetch><entity name="systemuser"><filter><condition entityname="nothing" attribute=""/></filter></entity></fetch>';
    await setEditorText(app, window, text);
    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+Home');
    for (let step = 0; step < text.indexOf('attribute=""') + 'attribute="'.length; step++) {
      await window.keyboard.press('ArrowRight');
    }
    await window.keyboard.press('Control+Space');

    await expect(window.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  });
});

test.describe('PER-203 the column list of an entityname follows the rule of the form', () => {
  const LINK = '<link-entity name="businessunit" from="businessunitid" to="businessunitid"';
  const entity = (body: string) => `<fetch><entity name="systemuser">${body}</entity></fetch>`;

  /** The cursor goes between the quotes of the `attribute` of the condition or the order that holds the entityname. */
  async function openColumnList(app: ElectronApplication, window: Page, text: string): Promise<void> {
    await setEditorText(app, window, text);
    await openCompletionAt(window, text.indexOf('attribute=""') + 'attribute="'.length);
  }

  async function expectNoColumnList(app: ElectronApplication, window: Page, text: string): Promise<void> {
    await setEditorText(app, window, text);
    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+Home');
    for (let step = 0; step < text.indexOf('attribute=""') + 'attribute="'.length; step++) {
      await window.keyboard.press('ArrowRight');
    }
    await window.keyboard.press('Control+Space');
    await expect(window.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  }

  test('an alias of a link that returns columns gives the columns, a filtering link or an ambiguous name gives none', async ({ app, window }) => {
    await openColumnList(app, window, entity(`${LINK} alias="b"/><order entityname="b" attribute=""/>`));
    expect(await completionLabels(window)).toContain('name');

    await expectNoColumnList(app, window, entity(`${LINK} alias="b" link-type="any"/><filter><condition entityname="b" attribute=""/></filter>`));
    await expectNoColumnList(app, window, entity(`${LINK}/>${LINK}/><order entityname="businessunit" attribute=""/>`));
    await expectNoColumnList(app, window, entity(`<link-entity name="systemuser" from="systemuserid" to="parentsystemuserid"/><order entityname="systemuser" attribute=""/>`));
  });
});
