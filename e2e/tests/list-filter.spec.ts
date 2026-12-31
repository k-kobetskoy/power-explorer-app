import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, selectRow, treeRow } from '../support/builder';
import { openCompletionAt, setEditorText } from '../support/editor';
import { expect, launchApp, test } from '../support/fixtures';
import { logRequests } from '../support/requests';
import { expectEnvironment, openSessionMenu } from '../support/tabs';

const WAIT = 60_000;

/** What only the filter asks for. The names of the solutions of the sandbox are not known here, so none is written. */
const FILTER_REQUEST = /\/(solutions|solutioncomponents)\?|\/(EntityDefinitions|Attributes)\?\$select=LogicalName,MetadataId/;

const entityField = (window: Page) => window.locator('#entity-name');
const options = (window: Page) => window.locator('[data-entity-option]');
const option = (window: Page, name: string) => window.locator(`[data-entity-option="${name}"]`);
const footer = (window: Page) => window.getByTestId('list-filter-footer');
const footerButton = (window: Page, name: string | RegExp) => footer(window).getByRole('button', { name });
const dialog = (window: Page) => window.getByRole('dialog', { name: 'Filter lists' });
const sourceField = (window: Page) => window.locator('#list-filter-source');
const count = (window: Page) => window.getByTestId('list-filter-count');
const focusedOnBody = (window: Page) => window.evaluate(() => document.activeElement === document.body);

async function openEntityList(window: Page): Promise<void> {
  await entityField(window).click();
  if (await entityField(window).getAttribute('aria-expanded') !== 'true') {
    await entityField(window).press('ArrowDown');
  }
  await expect(options(window).first()).toBeVisible({ timeout: WAIT });
}

/** Opens the list of a field and returns its options. */
async function openList(window: Page, field: string): Promise<Locator> {
  const input = window.locator(field);
  await input.click();
  if (await input.getAttribute('aria-expanded') !== 'true') {
    await input.press('ArrowDown');
  }
  const found = window.locator('hlm-autocomplete-content hlm-autocomplete-item');
  await expect(found.first()).toBeVisible({ timeout: WAIT });
  return found;
}

async function openSources(window: Page): Promise<Locator> {
  const found = window.locator('[data-source-option]');
  if (await sourceField(window).getAttribute('aria-expanded') !== 'true') {
    await sourceField(window).press('ArrowDown');
  }
  await expect(found.first()).toBeVisible({ timeout: WAIT });
  return found;
}

async function pickSource(window: Page, id: string): Promise<number> {
  await openSources(window);
  await window.locator(`[data-source-option="${id}"]`).click();
  await expect(count(window)).toHaveText(/\d tables?\s*$|passes this filter/, { timeout: WAIT });
  const text = (await count(window).innerText()).trim();
  const passing = /^([\d,]+) of /.exec(text)?.[1];
  return passing ? Number(passing.replace(/,/g, '')) : Number.NaN;
}

/** The solution with the fewest tables, but with some: it is the most likely one to leave out systemuser. */
async function pickSmallestSolution(window: Page): Promise<string> {
  const found = await openSources(window);
  const ids = await found.evaluateAll(items => items.map(item => item.getAttribute('data-source-option')!));
  let smallest: { id: string, tables: number } | undefined;
  for (const id of ids) {
    const tables = await pickSource(window, id);
    if (tables > 0 && (!smallest || tables < smallest.tables)) {
      smallest = { id, tables };
    }
  }
  expect(smallest, 'The sandbox has no solution that holds only a part of the tables').toBeDefined();
  await pickSource(window, smallest!.id);
  return (await sourceField(window).inputValue()).trim();
}

test.describe('PER-358 limit the lists of tables and columns', () => {
  test.use({ disposableProfile: true });

  test('a solution shortens the lists until it is turned off, hides no typed name, and is kept over a restart',
    async ({ app, window, network, profileDir }) => {
      test.setTimeout(240_000);
      const requests = logRequests(window);
      await expectEnvironment(window);
      await loadQuery(app, window, '<fetch top="3"><entity name="account"><attribute name="createdon"/></entity></fetch>');
      await selectRow(window, 'account');
      await openEntityList(window);
      await expect(footerButton(window, 'Filter tables and columns…')).toBeVisible();
      await expect.poll(() => options(window).count()).toBeGreaterThan(10);
      const all = await options(window).count();
      expect(requests.since().filter(url => FILTER_REQUEST.test(url))).toEqual([]);

      await footerButton(window, 'Filter tables and columns…').click();
      await expect(dialog(window)).toBeVisible();
      await expect(sourceField(window)).toBeFocused();
      await expect(dialog(window).getByRole('button', { name: 'Apply' })).toBeDisabled();
      const name = await pickSmallestSolution(window);
      await dialog(window).getByRole('button', { name: 'Apply' }).click();
      await expect(dialog(window)).toHaveCount(0);
      await expect(entityField(window)).toBeFocused();

      await openEntityList(window);
      await expect(footer(window)).toContainText(name);
      await expect(footer(window)).toContainText('hidden');
      await expect(option(window, 'account')).toBeVisible();
      await expect.poll(() => options(window).count()).toBeLessThan(all);
      const filtered = await options(window).count();

      await footerButton(window, 'Turn off').click();
      await expect(options(window)).toHaveCount(all);
      await expect(footerButton(window, `${name} is off`)).toBeVisible();
      await footerButton(window, 'Turn on').click();
      await expect(options(window)).toHaveCount(filtered);
      await expect(entityField(window)).toBeFocused();

      // A table the filter hides, typed by hand, is a table like any other
      await entityField(window).fill('systemuser');
      await expect(footer(window)).toContainText('hidden');
      await expect(option(window, 'systemuser')).toHaveCount(0);
      await entityField(window).press('Enter');
      await expect(treeRow(window, 'systemuser').first()).toBeVisible();
      await expect(treeRow(window, 'systemuser').first().locator('.error-icon')).toHaveCount(0);
      await window.getByRole('button', { name: 'Execute' }).click();
      await window.locator('button.view-tab', { hasText: 'Result' }).click();
      await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });
      await window.locator('button.view-tab', { hasText: 'Xml' }).click();

      // A column condition on top of the solution: the column picker shows the columns that pass until its toggle is released
      await selectRow(window, 'systemuser');
      await window.keyboard.press('ControlOrMeta+L');
      await dialog(window).getByRole('group', { name: 'Columns, type' }).getByRole('button', { name: 'Custom' }).click();
      await dialog(window).getByRole('button', { name: 'Apply' }).click();
      await expect(dialog(window)).toHaveCount(0);
      await window.getByTestId('columns-entry').click();
      const picker = window.getByRole('dialog');
      const toggle = picker.getByTestId('column-list-filter');
      const shown = async () => Number(/^\s*([\d,]+)/.exec(await picker.getByTestId('column-count').innerText())![1].replace(/,/g, ''));
      await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: WAIT });
      await expect(toggle).toContainText(name);
      // While the properties load the list is full: "N of M" says that they are applied
      await expect(picker.getByTestId('column-count')).toHaveText(/^\s*[\d,]+ of [\d,]+\s*$/, { timeout: WAIT });
      const limited = await shown();
      await toggle.click();
      await expect.poll(shown).toBeGreaterThan(limited);
      await picker.getByRole('button', { name: 'Cancel' }).click();
      await expect(picker).toHaveCount(0);

      const xml = '<fetch><entity name=""/></fetch>';
      await setEditorText(app, window, xml);
      await openCompletionAt(window, xml.indexOf('""') + 1);
      await window.locator('.cm-completionLabel', { hasText: /hides [\d,]+ more$/ }).click();
      await expect(dialog(window)).toBeVisible();
      await window.keyboard.press('Escape');
      await expect(dialog(window)).toHaveCount(0);
      expect(await focusedOnBody(window)).toBe(false);
      await expect(window.locator('.cm-content')).toContainText('name=""');

      await network.closeApp();
      const restarted = await launchApp(profileDir);
      try {
        const next = await restarted.firstWindow();
        await next.waitForLoadState('domcontentloaded');
        await expectEnvironment(next);
        await loadQuery(restarted, next, '<fetch top="3"><entity name="account"/></fetch>');
        await selectRow(next, 'account');
        await openEntityList(next);
        await expect(footer(next)).toContainText(name);
        await expect(footerButton(next, 'Turn off')).toBeVisible();
        await expect.poll(() => options(next).count()).toBeLessThan(all);
      } finally {
        await restarted.close();
      }
    });

  test('the dialog opens over Open view, by key and from the tab menu, and gives the focus back', async ({ app, window }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"/></fetch>');

    await window.locator('[data-tree]').focus();
    await window.keyboard.press('ControlOrMeta+O');
    const openView = window.getByRole('dialog', { name: 'Open view' });
    const table = window.locator('#open-view-table');
    await expect(openView).toBeVisible();
    await table.focus();
    await table.press('ArrowDown');
    await expect(window.locator('[data-entity-option]').first()).toBeVisible({ timeout: WAIT });
    await footerButton(window, 'Filter tables and columns…').click();
    await expect(dialog(window)).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(dialog(window)).toHaveCount(0);
    await expect(openView).toBeVisible();
    await expect(table).toBeFocused();

    await window.keyboard.press('ControlOrMeta+L');
    await expect(dialog(window)).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(dialog(window)).toHaveCount(0);
    expect(await focusedOnBody(window)).toBe(false);
    await window.keyboard.press('Escape');
    await window.keyboard.press('Escape');
    await expect(openView).toHaveCount(0);

    const menu = await openSessionMenu(window);
    await menu.getByRole('menuitem', { name: /^Filter lists…/ }).click();
    await expect(dialog(window)).toBeVisible();
    await dialog(window).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(window)).toHaveCount(0);
    expect(await focusedOnBody(window)).toBe(false);
  });

  test('every list of a form and of Open view leaves out what the filter hides', async ({ app, window }) => {
    test.setTimeout(240_000);
    await expectEnvironment(window);
    await loadQuery(app, window, '<fetch top="3"><entity name="account"><attribute name="name"/><order attribute="name"/>' +
      '<filter><condition attribute="name" operator="eq" valueof="name"/></filter>' +
      '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"/></entity></fetch>');

    const select = (kind: Parameters<typeof nodeRow>[1]) => () => nodeRow(window, kind).click();
    const selectLink = (mode: 'Relationships' | 'All entities') => async () => {
      await nodeRow(window, 'link entity').click();
      await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: mode }).click();
    };
    const openView = window.getByRole('dialog', { name: 'Open view' });
    const lists: { name: string, field: string, show: () => Promise<void> }[] = [
      { name: 'Attribute', field: '#attribute-name', show: select('attribute') },
      { name: 'Order', field: '#order-attribute', show: select('order') },
      { name: 'Condition', field: '#condition-attribute', show: select('condition') },
      { name: 'valueof', field: '#condition-valueof', show: select('condition') },
      { name: 'relationships of Link', field: '#link-entity-name', show: selectLink('Relationships') },
      { name: 'All entities of Link', field: '#link-entity-name', show: selectLink('All entities') },
      { name: 'From', field: '#link-from-attribute', show: select('link entity') },
      { name: 'To', field: '#link-to-attribute', show: select('link entity') },
      {
        name: 'table of Open view', field: '#open-view-table', show: async () => {
          await window.locator('[data-tree]').focus();
          await window.keyboard.press('ControlOrMeta+O');
          await expect(openView).toBeVisible();
        }
      }
    ];

    async function closeList(field: string): Promise<void> {
      await window.locator(field).press('Escape');
      await expect(window.locator('hlm-autocomplete-content')).toHaveCount(0);
      if (await openView.count()) {
        await openView.getByRole('button', { name: 'Close' }).click();
        await expect(openView).toHaveCount(0);
      }
    }

    const complete = new Map<string, string[]>();
    for (const { name, field, show } of lists) {
      await show();
      complete.set(name, await (await openList(window, field)).allInnerTexts());
      await closeList(field);
    }

    // Properties alone, so that every sandbox has something to hide: the standard tables and columns
    await window.keyboard.press('ControlOrMeta+L');
    for (const side of ['Tables', 'Columns']) {
      await dialog(window).getByRole('group', { name: `${side}, type` }).getByRole('button', { name: 'Custom' }).click();
    }
    await dialog(window).getByRole('button', { name: 'Apply' }).click();
    await expect(dialog(window)).toHaveCount(0);

    for (const { name, field, show } of lists) {
      await show();
      const found = await openList(window, field);
      await expect.poll(async () => {
        const offered = await found.allInnerTexts();
        return complete.get(name)!.filter(text => !offered.includes(text)).length;
      }, { message: `The list "${name}" offers all it offered without the filter`, timeout: WAIT }).toBeGreaterThan(0);
      await expect(footer(window)).toContainText('hidden');
      await closeList(field);
    }
  });
});
