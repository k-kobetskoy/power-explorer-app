import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, toast, treeRow } from '../support/builder';
import { editorText, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST, logRequests } from '../support/requests';

const WAIT = 60_000;

const baseQuery = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const editedQuery = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/></entity></fetch>';

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const question = (window: Page): Locator => window.getByRole('alertdialog');
const mark = (window: Page): Locator => window.locator('[data-testid="unparsed-edits-mark"]');
const hint = (window: Page): Locator => window.locator('[data-testid="execute-hint"]');
const rows = (window: Page): Locator => window.locator('tr.result-row');
const showTab = (window: Page, tab: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: tab }).click();
const answer = (window: Page, name: string): Promise<void> => question(window).getByRole('button', { name, exact: true }).click();

/** The tree holds `baseQuery`, the editor holds `editedQuery`. */
async function startWithUnparsedEdits(app: Parameters<typeof loadQuery>[0], window: Page): Promise<void> {
  await loadQuery(app, window, baseQuery);
  await expect(treeRow(window, 'fullname')).toBeVisible();
  await expect(execute(window)).toBeEnabled({ timeout: WAIT });
  await expect(mark(window)).toHaveText('');

  await setEditorText(app, window, editedQuery);
  await expect(mark(window)).toHaveText('Unparsed edits');
}

test.describe('PER-275 the hint of a key waits for the answer about unparsed edits', () => {
  const shortcutHint = (window: Page): Locator => window.getByTestId('shortcut-hint');

  /** Counts once and does not retry: a hint goes away by itself, so a retrying check would pass later. */
  async function pressAndExpectNoHint(window: Page, key: string): Promise<void> {
    await window.keyboard.press(key);
    await expect(question(window)).toBeVisible();
    expect(await shortcutHint(window).count()).toBe(0);
  }

  test('Delete shows no hint while the question is open, and none after Cancel', async ({ app, window }) => {
    await startWithUnparsedEdits(app, window);
    await treeRow(window, 'fullname').click();

    await pressAndExpectNoHint(window, 'Delete');
    await answer(window, 'Cancel');

    await expect(question(window)).toHaveCount(0);
    expect(await shortcutHint(window).count()).toBe(0);
    await expect(treeRow(window, 'fullname')).toBeVisible();
  });

  test('Ctrl+/ says Turn off after Discard edits', async ({ app, window }) => {
    await startWithUnparsedEdits(app, window);
    await treeRow(window, 'fullname').click();

    await pressAndExpectNoHint(window, 'Control+/');
    await answer(window, 'Discard edits');

    await expect(shortcutHint(window)).toContainText('Turn off');
    await expect(treeRow(window, 'fullname')).toHaveClass(/off/);
  });
});

test.describe('PER-289 Undo from a field of the form asks first', () => {
  /** A step to undo, then unparsed edits, and the focus back in the field. */
  async function undoFromAlias(app: Parameters<typeof loadQuery>[0], window: Page): Promise<Locator> {
    await loadQuery(app, window, baseQuery);
    await treeRow(window, 'fullname').click();
    const alias = window.locator('#attribute-alias');
    await alias.fill('x');
    await setEditorText(app, window, editedQuery);
    await expect(mark(window)).toHaveText('Unparsed edits');

    await alias.focus();
    await window.keyboard.press('ControlOrMeta+Z');
    return alias;
  }

  test('after Discard edits the field of the restored query has the focus', async ({ app, window }) => {
    const alias = await undoFromAlias(app, window);
    await answer(window, 'Discard edits');

    await expect(alias).toHaveValue('');
    await expect(alias).toBeFocused();
  });

  test('after Cancel the focus and the value stay', async ({ app, window }) => {
    const alias = await undoFromAlias(app, window);
    await answer(window, 'Cancel');

    await expect(question(window)).toHaveCount(0);
    await expect(alias).toHaveValue('x');
    await expect(alias).toBeFocused();
  });
});

test.describe('PER-121 unparsed edits in the XML editor are never lost without an answer', () => {
  test('the mark at Parse shows while the text differs from the tree, and goes with Undo and with Parse', async ({ app, window }) => {
    await startWithUnparsedEdits(app, window);

    await window.keyboard.press('ControlOrMeta+Z');
    await expect(mark(window)).toHaveText('');
    expect(withoutWhitespace(await editorText(window))).not.toContain('domainname');

    await setEditorText(app, window, editedQuery);
    await expect(mark(window)).toHaveText('Unparsed edits');

    await window.getByRole('button', { name: 'Parse' }).click();
    await expect(mark(window)).toHaveText('');
    await expect(treeRow(window, 'domainname')).toBeVisible();
  });

  test.describe('Execute', () => {
    test('Cancel runs nothing and leaves the text, the tree and the focus', async ({ app, window }) => {
      const requests = logRequests(window);
      await startWithUnparsedEdits(app, window);
      const before = requests.mark();

      await execute(window).click();
      await expect(question(window)).toContainText('Run the edited XML?');
      await expect(question(window).getByRole('button', { name: 'Cancel' })).toBeFocused();
      await answer(window, 'Cancel');

      await expect(question(window)).toHaveCount(0);
      await expect(execute(window)).toBeFocused();
      await expect(mark(window)).toHaveText('Unparsed edits');
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(editedQuery));
      await expect(treeRow(window, 'domainname')).toHaveCount(0);
      expect(requests.since(before).filter(address => QUERY_REQUEST.test(address))).toEqual([]);
    });

    test('Esc is Cancel', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);

      await execute(window).click();
      await window.keyboard.press('Escape');

      await expect(question(window)).toHaveCount(0);
      await expect(mark(window)).toHaveText('Unparsed edits');
    });

    test('Discard and execute runs the tree and shows it in the editor again', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);

      await execute(window).click();
      await answer(window, 'Discard and execute');

      await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
      await showTab(window, 'Xml');
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(baseQuery));
      await expect(mark(window)).toHaveText('');
      await expect(treeRow(window, 'domainname')).toHaveCount(0);
    });

    test('Parse and execute loads the text into the tree and runs it', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);

      await execute(window).click();
      await answer(window, 'Parse and execute');

      await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
      await showTab(window, 'Xml');
      await expect(treeRow(window, 'domainname')).toBeVisible();
      await expect(mark(window)).toHaveText('');
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(editedQuery));
    });

    test('Parse and execute of a text that does not parse runs nothing, says so, and shows the Xml tab', async ({ app, window }) => {
      const requests = logRequests(window);
      await startWithUnparsedEdits(app, window);
      const broken = '<fetch top="3"><entity name="systemuser"><not-a-tag/></entity></fetch>';
      await setEditorText(app, window, broken);
      await showTab(window, 'Result');
      const before = requests.mark();

      await execute(window).click();
      await answer(window, 'Parse and execute');

      await expect(toast(window).first()).toContainText('Query not run.');
      await expect(window.locator('.cm-content')).toBeVisible();
      await expect(window.locator('.cm-content')).toBeFocused();
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(broken));
      await expect(treeRow(window, 'fullname')).toBeVisible();
      expect(requests.since(before).filter(address => QUERY_REQUEST.test(address))).toEqual([]);
    });

    test('a click on a disabled Execute shows the reason, with the unparsed edits first, and asks nothing', async ({ app, window }) => {
      await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="nme"/></entity></fetch>');
      await expect(execute(window)).toHaveAttribute('aria-disabled', 'true', { timeout: WAIT });
      await setEditorText(app, window, editedQuery);
      await expect(mark(window)).toHaveText('Unparsed edits');

      await execute(window).click({ force: true });

      await expect(question(window)).toHaveCount(0);
      await expect(hint(window).locator('[data-testid="execute-hint-unparsed"]')).toContainText('The XML editor has unparsed edits');
      await expect(hint(window).locator('[data-testid="execute-hint-unparsed"]')).toContainText('Press Parse to load them into the query tree.');
      await expect(hint(window)).toContainText('Or fix 1 error in the current tree');
    });
  });

  test.describe('a change of the query', () => {
    test('a typed character in a form asks first: the field and the tree stay, Cancel keeps the text', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();
      const alias = window.locator('#attribute-alias');
      await expect(alias).toBeVisible();

      await alias.focus();
      await window.keyboard.type('x');

      await expect(question(window)).toContainText('Unparsed XML edits');
      await expect(question(window).getByRole('button', { name: 'Cancel' })).toBeFocused();
      await expect(alias).toHaveValue('');
      await answer(window, 'Cancel');

      await expect(question(window)).toHaveCount(0);
      await expect(alias).toHaveValue('');
      await expect(alias).toBeFocused();
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(editedQuery));
    });

    test('Discard edits shows the tree in the editor and applies the character once, in the same field', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();
      const alias = window.locator('#attribute-alias');

      await alias.focus();
      await window.keyboard.type('x');
      await answer(window, 'Discard edits');

      await expect(alias).toHaveValue('x');
      await expect(alias).toBeFocused();
      await expect(mark(window)).toHaveText('');
      await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(
        withoutWhitespace('<fetch top="3"><entity name="systemuser"><attribute name="fullname" alias="x"/></entity></fetch>'));
    });

    test('Parse edits loads the text into the tree and does not repeat the change', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();
      const alias = window.locator('#attribute-alias');

      await alias.focus();
      await window.keyboard.type('x');
      await answer(window, 'Parse edits');

      await expect(treeRow(window, 'domainname')).toBeVisible();
      await expect(mark(window)).toHaveText('');
      expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(editedQuery));
      await expect(window.locator('.tree')).toBeFocused();
    });

    test('the Entity field asks on the first character, and its list is closed', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'systemuser').click();
      const entity = window.locator('#entity-name');
      await expect(entity).toHaveValue('systemuser');

      await entity.focus();
      await window.keyboard.type('x');

      await expect(question(window)).toBeVisible();
      await expect(window.locator('hlm-autocomplete-item')).toHaveCount(0);
      await expect(entity).toHaveValue('systemuser');
      await answer(window, 'Cancel');

      await expect(entity).toHaveValue('systemuser');
      await expect(window.locator('hlm-autocomplete-item')).toHaveCount(0);
    });

    test('the clear button asks first; Cancel keeps the value and the focus on the button, Discard edits clears it and focuses the field with its list closed', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();
      const attribute = window.locator('#attribute-name');
      const clear = window.getByRole('button', { name: 'Clear', exact: true });
      await expect(attribute).toHaveValue('fullname');

      await clear.click();
      await answer(window, 'Cancel');

      await expect(question(window)).toHaveCount(0);
      await expect(attribute).toHaveValue('fullname');
      await expect(clear).toBeFocused();

      await clear.click();
      await answer(window, 'Discard edits');

      await expect(question(window)).toHaveCount(0);
      await expect(attribute).toHaveValue('');
      await expect(attribute).toBeFocused();
      await expect(window.locator('hlm-autocomplete-item')).toHaveCount(0);
      await expect(mark(window)).toHaveText('');
    });

    test('clicking a field, tabbing through it and selecting a node ask nothing', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();

      await window.locator('#attribute-alias').click();
      await window.keyboard.press('Tab');
      await treeRow(window, 'systemuser').click();
      await treeRow(window, 'fullname').click();

      await expect(question(window)).toHaveCount(0);
      await expect(mark(window)).toHaveText('Unparsed edits');
    });

    test('deleting a node asks first; Cancel keeps it, Discard edits deletes it from the tree', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'fullname').click();
      const remove = window.locator('.tree-row.selected').getByRole('button', { name: 'Delete node' });

      await remove.click();
      await answer(window, 'Cancel');
      await expect(treeRow(window, 'fullname')).toBeVisible();

      await remove.click();
      await answer(window, 'Discard edits');
      await expect(treeRow(window, 'fullname')).toHaveCount(0);
      await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(
        withoutWhitespace('<fetch top="3"><entity name="systemuser"/></fetch>'));
    });

    test('adding a node asks first, and Discard edits adds one', async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      await treeRow(window, 'systemuser').click();

      await window.getByRole('button', { name: 'Add order' }).click();
      await expect(question(window)).toBeVisible();
      await expect(nodeRow(window, 'order')).toHaveCount(0);
      await answer(window, 'Discard edits');

      await expect(nodeRow(window, 'order')).toBeVisible();
      await expect(window.locator('.tree-row', { has: window.locator('button[aria-label="Add another order"]') })).toHaveCount(1);
    });
  });
});

test.describe('PER-337 the focus of an outline button', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: "Discard edits" gets a --ring border on keyboard focus`, async ({ app, window }) => {
      // Without stored settings the theme follows the system
      await window.emulateMedia({ colorScheme: theme });
      await expect(window.locator('html.dark')).toHaveCount(theme === 'dark' ? 1 : 0);
      await startWithUnparsedEdits(app, window);
      const ring = await window.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('div'));
        probe.style.backgroundColor = 'var(--ring)';
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });

      await treeRow(window, 'fullname').click();
      await window.keyboard.press('Delete');
      // The focus starts on Cancel
      await expect(question(window).getByRole('button', { name: 'Cancel' })).toBeFocused();
      await window.keyboard.press('Tab');
      const discard = question(window).getByRole('button', { name: 'Discard edits' });
      await expect(discard).toBeFocused();

      await expect(discard).toHaveCSS('border-top-color', ring);
    });
  }
});

test.describe('PER-336 a click on the eye with unparsed edits', () => {
  for (const choice of ['Cancel', 'Discard edits']) {
    test(`the question has the focus, and after "${choice}" the tree has it`, async ({ app, window }) => {
      await startWithUnparsedEdits(app, window);
      const row = treeRow(window, 'fullname');

      await row.hover();
      await row.getByRole('button', { name: 'Turn off' }).click();
      await expect(question(window).getByRole('button', { name: 'Cancel' })).toBeFocused();
      await answer(window, choice);

      await expect(question(window)).toHaveCount(0);
      await expect(window.locator('[data-tree]')).toBeFocused();
    });
  }
});
