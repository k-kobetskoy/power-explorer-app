import { ElectronApplication, Locator, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, openSettings, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;

const baseQuery =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/><attribute name="internalemailaddress"/></entity></fetch>';
const filteredQuery =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
  '<filter><condition attribute="fullname" operator="eq" value="no-such-user-for-per-177"/></filter></entity></fetch>';

const tree = (window: Page): Locator => window.locator('[data-tree]');
const rows = (window: Page): Locator => window.locator('tr.result-row');
const showTab = (window: Page, tab: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: tab }).click();
const xml = async (window: Page): Promise<string> => withoutWhitespace(await editorText(window));
const selectedRow = (window: Page): Locator => window.locator('.tree-row.selected');
/** The first name comes before the second in the editor text. */
const inOrder = async (window: Page, first: string, second: string): Promise<boolean> => {
  const text = await xml(window);
  return text.indexOf(first) >= 0 && text.indexOf(first) < text.indexOf(second);
};
const focusedId = (window: Page): Promise<string> => window.evaluate(() => document.activeElement?.id ?? '');
const focusInForm = (window: Page): Promise<boolean> => window.evaluate(() => !!document.activeElement?.closest('.form-body'));

async function start(app: ElectronApplication, window: Page, query = baseQuery): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, 'fullname').first()).toBeVisible({ timeout: WAIT });
}

/** A click on a row selects it and leaves the focus on the tree, the one tab stop of the tree panel. */
async function focusTree(window: Page, text = 'systemuser'): Promise<void> {
  await treeRow(window, text).first().click();
  await expect(tree(window)).toBeFocused();
}

async function execute(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Execute' }).click();
  await showTab(window, 'Result');
}

async function columns(window: Page): Promise<string[]> {
  await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
  return window.locator('th.result-header-cell').allInnerTexts();
}

test.describe('PER-275 the row of the Fetch node', () => {
  const flaggedQuery = '<fetch distinct="true" returntotalrecordcount="true"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
  const fetchRow = (window: Page): Locator => window.getByRole('treeitem').first();

  test('keeps the label Fetch after its two flags are unchecked and Top is empty', async ({ app, window }) => {
    await start(app, window, flaggedQuery);
    await fetchRow(window).click();
    await expect(field(window, 'root-top')).toHaveValue('');
    await expect(fetchRow(window)).toHaveText('Trc Dst');

    await window.locator('#distinct-checkbox').click();
    await window.locator('#total-records-count-checkbox').click();

    await expect.poll(() => xml(window)).not.toContain('="true"');
    await expect(fetchRow(window)).toHaveText('Fetch');
  });

  test('its menu does not offer Add another', async ({ app, window }) => {
    await start(app, window);

    await fetchRow(window).click({ button: 'right' });

    await expect(window.getByTestId('row-menu')).toBeVisible();
    await expect(window.getByTestId('menu-add-another')).toBeDisabled();
  });
});

test.describe('PER-177 turn a node off', () => {
  test('a turned-off filter changes the result, shows as an off: comment, and can be turned on again', async ({ app, window }) => {
    await start(app, window, filteredQuery);

    await execute(window);
    await expect(window.locator('.no-data-message p', { hasText: /^\s*No results\s*$/ })).toBeVisible({ timeout: WAIT });

    await showTab(window, 'Xml');
    const filter = nodeRow(window, 'filter');
    await filter.click();
    await filter.getByRole('button', { name: 'Turn off' }).click();
    await expect(filter).toHaveClass(/off/);
    await expect(filter.getByRole('button', { name: 'Turn on' })).toBeVisible();
    await expect(window.getByTestId('off-banner')).toContainText('Off. Not sent to Dataverse.');
    await expect.poll(() => xml(window)).toContain('<!--off:');

    await execute(window);
    await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);

    await showTab(window, 'Xml');
    await filter.getByRole('button', { name: 'Turn on' }).click();
    await expect(filter).not.toHaveClass(/off/);
    await expect.poll(() => xml(window)).not.toContain('<!--off:');

    await execute(window);
    await expect(window.locator('.no-data-message p', { hasText: /^\s*No results\s*$/ })).toBeVisible({ timeout: WAIT });
  });

  test('Dataverse accepts a filter whose conditions are all turned off', async ({ app, window }) => {
    await start(app, window, filteredQuery);
    await focusTree(window, 'no-such-user-for-per-177');

    await window.keyboard.press('Control+/');
    await expect(selectedRow(window)).toHaveClass(/off/);
    await expect.poll(() => xml(window)).toContain('<!--off:');

    await execute(window);
    await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('Ctrl+/ turns the selected node off and on, and the entity cannot be turned off', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');

    await window.keyboard.press('Control+/');
    await expect(treeRow(window, 'domainname')).toHaveClass(/off/);
    await window.keyboard.press('Control+/');
    await expect(treeRow(window, 'domainname')).not.toHaveClass(/off/);

    await focusTree(window, 'systemuser');
    await window.keyboard.press('Control+/');
    await expect(window.getByTestId('shortcut-hint')).toHaveText("Can't turn off entity");
    await expect(treeRow(window, 'systemuser').first()).not.toHaveClass(/off/);
  });
});

test.describe('PER-177 undo, redo and reset', () => {
  test('a deleted node comes back with Undo and goes again with Redo, from the strip and from the keyboard', async ({ app, window }) => {
    await start(app, window);
    const row = treeRow(window, 'domainname');

    await row.click();
    await row.getByRole('button', { name: 'Delete node' }).click();
    await expect(row).toHaveCount(0);

    await window.getByTestId('undo').click();
    await expect(row).toBeVisible();
    await window.getByTestId('redo').click();
    await expect(row).toHaveCount(0);

    await focusTree(window, 'fullname');
    await window.keyboard.press('Control+Z');
    await expect(row).toBeVisible();
    await window.keyboard.press('Control+Y');
    await expect(row).toHaveCount(0);
    await window.keyboard.press('Control+Z');
    await window.keyboard.press('Control+Shift+Z');
    await expect(row).toHaveCount(0);
  });

  test('Undo in the editor goes to the builder history when the editor has no text history of its own', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');
    await window.keyboard.press('Control+/');
    await expect.poll(() => xml(window)).toContain('<!--off:');

    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+Z');

    await expect.poll(() => xml(window)).not.toContain('<!--off:');
    await expect(treeRow(window, 'domainname')).not.toHaveClass(/off/);
    await expect(window.getByTestId('shortcut-hint')).toHaveText(/Undo in builder/);
  });

  test('Reset gives an empty query, and Undo brings the old one back', async ({ app, window }) => {
    await start(app, window);

    await window.getByTestId('reset').click();
    await expect(treeRow(window, 'domainname')).toHaveCount(0);
    await expect.poll(() => xml(window)).not.toContain('systemuser');
    await expect(window.getByRole('treeitem')).toHaveCount(2);
    await expect(window.getByRole('treeitem').nth(1)).toHaveClass(/selected/);

    await window.getByTestId('undo').click();
    await expect(treeRow(window, 'domainname')).toBeVisible();
    await expect.poll(() => xml(window)).toContain('domainname');
  });
});

test.describe('PER-177 duplicate and move', () => {
  test('Move up changes the order in the XML and the order of the columns in the result', async ({ app, window }) => {
    await start(app, window);
    await execute(window);
    const before = await columns(window);

    await showTab(window, 'Xml');
    await focusTree(window, 'internalemailaddress');
    await window.keyboard.press('Alt+ArrowUp');

    await expect.poll(() => inOrder(window, 'internalemailaddress', 'domainname')).toBe(true);
    await expect(selectedRow(window)).toContainText('internalemailaddress');

    await execute(window);
    const after = await columns(window);
    expect(after).not.toEqual(before);
    expect([...after].sort()).toEqual([...before].sort());
  });

  test('Move at the end of the list does nothing and says so; the row menu offers Move up and down', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'fullname');

    await window.keyboard.press('Alt+ArrowUp');
    await expect(window.getByTestId('shortcut-hint')).toHaveText('Already first');

    await window.keyboard.press('Shift+F10');
    const menu = window.getByTestId('row-menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByTestId('menu-move-up')).toBeDisabled();
    await expect(menu.getByTestId('menu-move-down')).toBeEnabled();
    await menu.getByTestId('menu-move-down').click();
    await expect.poll(() => inOrder(window, 'domainname', 'fullname')).toBe(true);
  });

  test('Ctrl+D puts a copy under the original and selects it', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');

    await window.keyboard.press('Control+D');

    await expect(treeRow(window, 'domainname')).toHaveCount(2);
    await expect.poll(async () => ((await xml(window)).match(/domainname/g) ?? []).length).toBe(2);
    await expect(window.getByTestId('shortcut-hint')).toHaveText(/Duplicate/);
  });
});

test.describe('PER-177 tree keyboard', () => {
  test('arrows, Home, End, collapse and expand, Delete, and the roles of the tree', async ({ app, window }) => {
    await start(app, window);
    await expect(tree(window)).toHaveAttribute('role', 'tree');
    await expect(window.getByRole('treeitem')).toHaveCount(5);
    await expect(treeRow(window, 'fullname')).toHaveAttribute('aria-level', '3');
    await expect(treeRow(window, 'fullname')).toHaveAttribute('aria-setsize', '3');
    await expect(treeRow(window, 'domainname')).toHaveAttribute('aria-posinset', '2');

    await focusTree(window, 'systemuser');
    await window.keyboard.press('ArrowDown');
    await expect(selectedRow(window)).toContainText('fullname');
    await window.keyboard.press('End');
    await expect(selectedRow(window)).toContainText('internalemailaddress');
    await window.keyboard.press('Home');
    await expect(window.getByRole('treeitem').first()).toHaveClass(/selected/);

    await window.keyboard.press('ArrowDown');
    await window.keyboard.press('ArrowLeft');
    await expect(treeRow(window, 'fullname')).toHaveCount(0);
    await expect(treeRow(window, 'systemuser').first()).toHaveAttribute('aria-expanded', 'false');
    await window.keyboard.press('ArrowRight');
    await expect(treeRow(window, 'fullname')).toBeVisible();
    await window.keyboard.press('ArrowRight');
    await expect(selectedRow(window)).toContainText('fullname');
    await window.keyboard.press('ArrowLeft');
    await expect(selectedRow(window)).toContainText('systemuser');

    await treeRow(window, 'domainname').click();
    await window.keyboard.press('Delete');
    await expect(treeRow(window, 'domainname')).toHaveCount(0);
    await expect(selectedRow(window)).toContainText('internalemailaddress');
  });

  test('Enter goes to the form and Esc back to the tree; a click on a row leaves the focus on the tree', async ({ app, window }) => {
    await start(app, window);

    await focusTree(window, 'fullname');
    expect(await focusInForm(window)).toBe(false);

    await window.keyboard.press('Enter');
    await expect.poll(() => focusInForm(window)).toBe(true);
    // The first Esc can close the list of the field; the next one leaves the form
    await expect(async () => {
      await window.keyboard.press('Escape');
      await expect(tree(window)).toBeFocused({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  });

  test('Expand all and Collapse all, and the selection stays on a node that is shown', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'domainname').click();

    await window.getByTestId('collapse-all').click();
    await expect(treeRow(window, 'domainname')).toBeVisible();
    await expect(treeRow(window, 'systemuser').first()).toHaveAttribute('aria-expanded', 'true');

    await window.getByTestId('expand-all').click();
    await expect(window.getByRole('treeitem')).toHaveCount(5);
  });
});

test.describe('PER-186 focus goes to the new node', () => {
  test('after Add Link, Add another and a Link in the N:N card the focus is on the first empty field; after Duplicate it is on the tree; a click on a row moves nothing', async ({ app, window }) => {
    await start(app, window, filteredQuery);

    await treeRow(window, 'systemuser').first().click();
    await expect(tree(window)).toBeFocused();
    expect(await focusInForm(window)).toBe(false);

    await window.getByRole('button', { name: 'Add link' }).click();
    await expect.poll(() => focusedId(window)).toBe('link-entity-name');
    await expect(nodeRow(window, 'link entity')).toBeVisible();

    await treeRow(window, 'fullname').first().click();
    await expect(tree(window)).toBeFocused();
    await treeRow(window, 'fullname').first().getByRole('button', { name: 'Add another attribute' }).click();
    await expect.poll(() => focusedId(window)).toBe('attribute-name');

    // The Entity of a condition is a list that always has a value: the Attribute is the first field that is empty
    await nodeRow(window, 'condition').click();
    await expect(tree(window)).toBeFocused();
    await nodeRow(window, 'condition').getByRole('button', { name: 'Add another condition' }).click();
    await expect.poll(() => focusedId(window)).toBe('condition-attribute');
    await expect(field(window, 'condition-attribute')).toHaveValue('');
  });

  test('Duplicate puts the focus on the tree and selects the copy, from the keyboard and from the row menu', async ({ app, window }) => {
    await start(app, window);

    await focusTree(window, 'fullname');
    await window.keyboard.press('Control+D');
    await expect(treeRow(window, 'fullname')).toHaveCount(2);
    await expect(tree(window)).toBeFocused();
    await expect(selectedRow(window)).toContainText('fullname');

    await treeRow(window, 'domainname').click({ button: 'right' });
    await window.getByTestId('menu-duplicate').click();
    await expect(treeRow(window, 'domainname')).toHaveCount(2);
    await expect(tree(window)).toBeFocused();
    expect(await focusInForm(window)).toBe(false);
  });

  test('the Add another button of the form puts the focus on the first empty field of the new node', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'fullname').click();

    await window.locator('app-node-actions').getByRole('button', { name: 'Add another attribute' }).click();

    await expect.poll(() => focusedId(window)).toBe('attribute-name');
  });
});

test.describe('PER-177 Ctrl+Z in a field of the form', () => {
  test('text that is not applied yet is erased by the browser: the node stays and the focus stays in the field', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'systemuser').first().click();
    const name = field(window, 'entity-name');

    await name.click();
    await window.keyboard.press('End');
    await window.keyboard.type('xyz');
    await expect(name).toHaveValue('systemuserxyz');

    // The browser may take the text back in more than one step
    await expect(async () => {
      await window.keyboard.press('Control+Z');
      await expect(name).toHaveValue('systemuser', { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(name).toBeFocused();
    await expect(treeRow(window, 'fullname')).toBeVisible();
    await expect(treeRow(window, 'systemuser').first()).toBeVisible();
    await expect(window.getByTestId('shortcut-hint')).toHaveCount(0);
  });

  test('an applied value is a step of the builder, and the focus returns to the field with the same id', async ({ app, window }) => {
    await start(app, window, filteredQuery);
    await nodeRow(window, 'condition').click();
    const attribute = field(window, 'condition-attribute');

    await attribute.fill('domainname');
    await expect(window.locator('hlm-autocomplete-item').first()).toBeVisible({ timeout: WAIT });
    await attribute.press('Enter');
    // The pick clears the value of the old column
    await expect.poll(() => xml(window)).toContain('attribute="domainname"operator="eq"/>');

    await window.keyboard.press('Control+Z');

    // The typed column and what the pick clears are one step
    await expect.poll(() => xml(window)).toContain('attribute="fullname"operator="eq"value="no-such-user-for-per-177"');
    await expect.poll(() => focusedId(window)).toBe('condition-attribute');
    await expect(window.getByTestId('shortcut-hint')).toHaveText(/Undo/);
  });

  test('when the field is gone after Undo the focus goes to the tree, not to the page', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add link' }).click();
    await expect.poll(() => focusedId(window)).toBe('link-entity-name');

    await window.keyboard.press('Control+Z');

    await expect(nodeRow(window, 'link entity')).toHaveCount(0);
    await expect(tree(window)).toBeFocused();
  });
});

test.describe('PER-177 tree row buttons and editor details', () => {
  test('the ⋯ button opens the row menu, and the buttons take no room while the row is at rest', async ({ app, window }) => {
    await start(app, window);
    const row = treeRow(window, 'domainname');
    const actions = row.locator('.node-actions');

    await treeRow(window, 'fullname').click();
    await window.mouse.move(0, 0);
    await expect(actions).toBeHidden();

    await row.hover();
    await expect(actions).toBeVisible();
    await row.getByTestId('row-more').click();
    await expect(window.getByTestId('row-menu')).toBeVisible();
    await expect(window.getByTestId('menu-duplicate')).toBeEnabled();
    await expect(window.getByTestId('menu-move-up')).toBeEnabled();
    await window.mouse.move(0, 0);
    await expect(actions).toBeVisible();

    await window.getByTestId('menu-move-up').click();
    await expect.poll(() => inOrder(window, 'domainname', 'fullname')).toBe(true);
  });

  test('a comment is muted in the editor, and the hint is not lower than a line of code', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');
    await window.keyboard.press('Control+/');
    await expect.poll(() => xml(window)).toContain('<!--off:');

    const colors = await window.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--editor-muted-foreground)';
      document.body.appendChild(probe);
      const muted = getComputedStyle(probe).color;
      probe.remove();
      const lines = Array.from(document.querySelectorAll('.cm-line')).filter(line => line.textContent?.includes('off:'));
      const spans = lines.flatMap(line => Array.from(line.querySelectorAll('span')));
      return { muted, comment: spans.map(span => getComputedStyle(span).color) };
    });
    expect(colors.comment.length).toBeGreaterThan(0);
    expect(colors.comment.every(color => color === colors.muted)).toBe(true);

    await window.keyboard.press('Control+Y');
    const hint = window.getByTestId('shortcut-hint');
    await expect(hint).toBeVisible();
    expect(await hint.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(20);
  });

  test('the hint shows the keys that were pressed', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');
    await window.keyboard.press('Control+/');
    await window.keyboard.press('Control+Z');

    await window.keyboard.press('Control+Shift+Z');

    await expect(window.getByTestId('shortcut-hint')).toContainText('Ctrl+Shift+Z');
    await expect(window.getByTestId('shortcut-hint')).toContainText('Redo');
  });

  test('Ctrl+Z in the editor keeps the redo of the typed text instead of going to the builder', async ({ app, window }) => {
    await start(app, window);
    await focusTree(window, 'domainname');
    await window.keyboard.press('Control+/');
    await expect.poll(() => xml(window)).toContain('<!--off:');

    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+End');
    await window.keyboard.type(' ');
    await window.keyboard.press('Control+Z');
    await window.keyboard.press('Control+Z');

    // The second key finds no text to undo, but there is one to redo: it does nothing
    await expect.poll(() => xml(window)).toContain('<!--off:');
    await window.keyboard.press('Control+Y');
    await expect.poll(() => xml(window)).toContain('<!--off:');
  });
});

test.describe('PER-177 active pane, hints and Copy XML', () => {
  test('the dot follows the focus and a shortcut shows its hint for a moment, with a count on a repeat', async ({ app, window }) => {
    await start(app, window);
    const dots = window.getByTestId('pane-dot');

    await focusTree(window, 'fullname');
    await expect(dots.first()).toHaveClass(/active/);
    await expect(dots.last()).not.toHaveClass(/active/);

    await window.keyboard.press('Control+Y');
    await window.keyboard.press('Control+Y');
    await expect(window.getByTestId('shortcut-hint')).toHaveText(/Nothing to redo.*2/);
    await expect(window.getByTestId('shortcut-hint')).toHaveCount(0, { timeout: 5_000 });

    await window.locator('.cm-content').click();
    await expect(dots.last()).toHaveClass(/active/);
    await expect(dots.first()).not.toHaveClass(/active/);
  });

  test('the Shortcut hints setting turns the hint off, and the shortcut still works', async ({ app, window }) => {
    await start(app, window);
    let dialog = await openSettings(window, 'Keyboard');
    const hints = dialog.getByRole('switch', { name: 'Shortcut hints' });
    await expect(hints).toBeChecked();

    try {
      await hints.click();
      await window.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      await focusTree(window, 'domainname');
      await window.keyboard.press('Control+/');
      await expect(treeRow(window, 'domainname')).toHaveClass(/off/);
      await expect(window.getByTestId('shortcut-hint')).toHaveCount(0);
    } finally {
      dialog = await openSettings(window, 'Keyboard');
      if (!(await dialog.getByRole('switch', { name: 'Shortcut hints' }).isChecked())) {
        await dialog.getByRole('switch', { name: 'Shortcut hints' }).click();
      }
      await window.keyboard.press('Escape');
    }
  });

  test('Ctrl+, opens Settings from the tree and from the editor', async ({ app, window }) => {
    await start(app, window);

    await focusTree(window, 'fullname');
    await window.keyboard.press('Control+,');
    await expect(window.getByRole('dialog')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.getByRole('dialog')).toHaveCount(0);

    await window.locator('.cm-content').click();
    await window.keyboard.press('Control+,');
    await expect(window.getByRole('dialog')).toBeVisible();
    await window.keyboard.press('Escape');
  });

  test('Copy XML puts the text of the editor on the clipboard and says Copied for a moment', async ({ app, window }) => {
    await start(app, window);
    const button = window.getByTestId('copy-xml');
    await expect(button).toContainText('Copy XML');

    await button.click();

    await expect(button).toContainText('Copied');
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    expect(withoutWhitespace(copied)).toBe(await xml(window));
    await expect(button).toContainText('Copy XML', { timeout: 5_000 });
  });
});
