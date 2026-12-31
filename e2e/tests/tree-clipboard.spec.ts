import { ElectronApplication, Locator, Page } from '@playwright/test';
import { loadQuery, pressHistory, toast, treeRow } from '../support/builder';
import { clipboardText, keepingClipboard, setClipboardText } from '../support/clipboard';
import { editorText, withoutWhitespace } from '../support/editor';
import { newTabOn } from '../support/environments';
import { expect, test } from '../support/fixtures';
import { expectEnvironment, tabs } from '../support/tabs';

const WAIT = 60_000;

const SOURCE =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/>' +
  '<filter><condition attribute="fullname" operator="eq" value="copied-per-355"/></filter></entity></fetch>';
const TARGET = '<fetch top="3"><entity name="systemuser"><attribute name="internalemailaddress"/></entity></fetch>';

const tree = (window: Page): Locator => window.locator('[data-tree]');
const hint = (window: Page): Locator => window.getByTestId('shortcut-hint');
const menu = (window: Page): Locator => window.getByTestId('row-menu');
const selectedRow = (window: Page): Locator => window.locator('.tree-row.selected');
const xml = async (window: Page): Promise<string> => withoutWhitespace(await editorText(window));

async function start(app: ElectronApplication, window: Page, query = SOURCE): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, 'systemuser').first()).toBeVisible({ timeout: WAIT });
}

/** A click on a row selects it and leaves the focus on the tree */
async function focusRow(window: Page, text: string | RegExp): Promise<void> {
  await treeRow(window, text).first().click();
  await expect(tree(window)).toBeFocused();
}

test.describe('PER-355 cut, copy and paste nodes of the query tree', () => {
  test.use({ disposableProfile: true });

  test('a filter copied with the keys is pasted into the query of another tab', async ({ app, window, sandbox }) => {
    await keepingClipboard(app, async () => {
      await expectEnvironment(window);
      await start(app, window);
      await newTabOn(window, sandbox.environmentUrl, 'first environment');
      await start(app, window, TARGET);

      await tabs(window).first().click();
      await focusRow(window, /^and$/);
      await window.keyboard.press('ControlOrMeta+C');

      await expect(hint(window)).toContainText('Copy');
      expect(await clipboardText(app)).toContain('<condition attribute="fullname" operator="eq" value="copied-per-355" />');

      await tabs(window).nth(1).click();
      await focusRow(window, 'systemuser');
      await window.keyboard.press('ControlOrMeta+V');

      await expect(hint(window)).toContainText('Paste');
      await expect(selectedRow(window)).toHaveText('and');
      await expect(treeRow(window, 'copied-per-355')).toBeVisible();
      await expect.poll(() => xml(window)).toContain('value="copied-per-355"');

      await tabs(window).first().click();
      await expect(treeRow(window, 'domainname')).toBeVisible();
    });
  });

  test('a cut removes the node, and one Undo brings it back', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await start(app, window);
      await focusRow(window, 'domainname');
      await window.keyboard.press('ControlOrMeta+X');

      await expect(treeRow(window, 'domainname')).toHaveCount(0);
      await expect(hint(window)).toContainText('Cut');
      await expect(tree(window)).toBeFocused();
      expect(await clipboardText(app)).toBe('<attribute name="domainname" />');

      await pressHistory(window, 'undo');
      await expect(treeRow(window, 'domainname')).toHaveCount(1);

      await focusRow(window, /^Top:3$/);
      await window.keyboard.press('ControlOrMeta+X');
      await expect(hint(window)).toContainText("Can't cut fetch");
      await window.keyboard.press('Shift+F10');
      await expect(menu(window)).toBeVisible();
      await expect(window.getByTestId('menu-cut')).toBeDisabled();
    });
  });

  test('text from elsewhere is pasted whole, with its comments and turned-off nodes', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await start(app, window, TARGET);
      await setClipboardText(app,
        '<attribute name="fullname" />\n<!-- second -->\n<attribute name="title" />\n<!--off: <attribute name="domainname" /> -->');
      await focusRow(window, 'systemuser');
      await window.keyboard.press('ControlOrMeta+V');

      await expect(treeRow(window, 'fullname')).toBeVisible();
      await expect(treeRow(window, 'title')).toBeVisible();
      await expect(treeRow(window, 'domainname')).toHaveClass(/\boff\b/);
      await expect(selectedRow(window)).toContainText('domainname');
      await expect.poll(() => xml(window)).toContain('<!--second-->');

      await pressHistory(window, 'undo');
      await expect(treeRow(window, 'fullname')).toHaveCount(0);
      await expect(treeRow(window, 'title')).toHaveCount(0);
    });
  });

  test('a paste that cannot be made says why and changes nothing', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await start(app, window, TARGET);
      const before = await xml(window);

      await setClipboardText(app, '<condition attribute="fullname" operator="null" />');
      await focusRow(window, 'systemuser');
      await window.keyboard.press('ControlOrMeta+V');
      await expect(toast(window)).toContainText('Not pasted. <condition> can only go inside <filter>.');

      // The next refusal takes the place of the first one
      await setClipboardText(app, 'just some words');
      await focusRow(window, 'systemuser');
      await window.keyboard.press('ControlOrMeta+V');
      await expect(toast(window)).toContainText('Not pasted. The clipboard has no FetchXML.');
      await expect(toast(window)).toHaveCount(1);

      await setClipboardText(app, TARGET);
      await window.keyboard.press('ControlOrMeta+V');
      await expect(toast(window)).toContainText('Not pasted. The clipboard has a whole query. Paste it in the XML editor.');

      expect(await xml(window)).toBe(before);
      await expect(tree(window)).toBeFocused();
    });
  });

  test('the menu of the Entity row takes the keys and pastes, cuts and copies', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await start(app, window, TARGET);
      await setClipboardText(app, '<attribute name="fullname" />');
      await focusRow(window, 'systemuser');
      await window.keyboard.press('Shift+F10');

      // The eye and Duplicate do not apply to the entity: the first item that does has the focus
      await expect(menu(window).locator('[role="menuitem"]:focus')).toHaveCount(1);
      await window.getByTestId('menu-paste').focus();
      await window.keyboard.press('Enter');
      await expect(menu(window)).toHaveCount(0);
      await expect(selectedRow(window)).toHaveText('fullname');
      await expect(tree(window)).toBeFocused();

      await treeRow(window, 'fullname').click({ button: 'right' });
      await window.getByTestId('menu-cut').click();
      await expect(treeRow(window, 'fullname')).toHaveCount(0);
      expect(await clipboardText(app)).toBe('<attribute name="fullname" />');

      await treeRow(window, 'internalemailaddress').click({ button: 'right' });
      await window.getByTestId('menu-copy').click();
      await expect.poll(() => clipboardText(app)).toBe('<attribute name="internalemailaddress" />');
    });
  });

  test('Ctrl+C in the editor still copies the text of the editor', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await start(app, window, TARGET);
      await window.locator('.cm-content').click();
      await window.keyboard.press('ControlOrMeta+A');
      await window.keyboard.press('ControlOrMeta+C');
      await expect.poll(() => clipboardText(app)).toContain('<fetch top="3">');

      // With that selection still on the page, the keys on the tree are about the node
      await focusRow(window, 'internalemailaddress');
      await window.keyboard.press('ControlOrMeta+C');
      await expect.poll(() => clipboardText(app)).toBe('<attribute name="internalemailaddress" />');
    });
  });
});
