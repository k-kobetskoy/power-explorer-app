import { Page, Route } from '@playwright/test';
import { dismissErrorDialog, errorIcon, errorText, loadQuery, nodeRow, treeRow } from '../support/builder';
import { completionLabels, editorText, openCompletionAt, setEditorText } from '../support/editor';
import { connectFromRecent, connectTo, toolbarName } from '../support/environments';
import { expect, test } from '../support/fixtures';
import { ENTITY_LIST, QUERY_REQUEST, columnList, environmentOriginsOf, jsonResponse, logRequests, originOf, requestsTo } from '../support/requests';

const METADATA_WAIT = 60_000;

const resultRows = (window: Page) => window.locator('tr.result-row');
const openTab = (window: Page, tab: 'Xml' | 'Result') => window.locator('button.view-tab', { hasText: tab }).click();
const executeButton = (window: Page) => window.getByRole('button', { name: 'Execute' });

/** Waits for two frames: what the app was going to draw from an answer that has just arrived is on the screen by then. */
const afterRender = (window: Page) => window.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Lets a held request go on. A request the app has cancelled cannot go on, which is the point of the test. */
async function release(window: Page, routes: Route[]): Promise<void> {
  for (const route of routes.splice(0)) {
    await route.continue().catch(() => undefined);
  }
  await afterRender(window);
}

async function waitForStart(window: Page): Promise<void> {
  await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
}

const SYSTEM_USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

test.describe('PER-16, PER-20, PER-10, PER-30, PER-85 what a switch keeps and what it asks again', () => {
  test.use({ disposableProfile: true });

  const withJoin = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
    '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity></entity></fetch>';

  test('the tree and the shown rows stay, the query is not sent again, and the lists are asked for again', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    const second = sandbox.secondEnvironmentOrigins;
    const log = logRequests(window);
    const entityListsOf = (urls: string[], origins: string[]) => requestsTo(urls, origins).filter(address => ENTITY_LIST.test(address));
    /** What the user sees of the result, the tree and the editor */
    const shown = async () => {
      await openTab(window, 'Result');
      const rows = await resultRows(window).allInnerTexts();
      const tree = await window.locator('.tree-row').allInnerTexts();
      await openTab(window, 'Xml');
      return { rows, tree, xml: await editorText(window) };
    };

    await waitForStart(window);
    await loadQuery(app, window, withJoin);
    await executeButton(window).click();
    await openTab(window, 'Result');
    await expect(resultRows(window).first()).toBeVisible({ timeout: 60_000 });
    const before = await shown();
    expect(before.rows.length).toBeGreaterThan(0);

    // On the second environment (PER-16, PER-20, PER-10, PER-30, PER-85)
    const toSecond = log.mark();
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect.poll(() => entityListsOf(log.since(toSecond), second).length, { message: 'the list of tables was not asked for again', timeout: METADATA_WAIT }).toBeGreaterThan(0);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    const onSecond = log.since(toSecond);
    expect(requestsTo(onSecond, first), 'a request went to the environment that was left').toEqual([]);
    expect(onSecond.filter(address => QUERY_REQUEST.test(address)), 'the executed query was sent again').toEqual([]);
    expect(await shown()).toEqual(before);
    // Back on the first one: what was dropped is asked for again, and nothing goes to the second
    const toFirst = log.mark();
    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    await expect.poll(() => entityListsOf(log.since(toFirst), first).length, { message: 'the list of tables was not asked for again', timeout: METADATA_WAIT }).toBeGreaterThan(0);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    const onFirst = log.since(toFirst);
    expect(requestsTo(onFirst, second), 'a request went to the environment that was left').toEqual([]);
    expect(onFirst.filter(address => QUERY_REQUEST.test(address)), 'the executed query was sent again').toEqual([]);
    expect(await shown()).toEqual(before);
    expect(environmentOriginsOf(onFirst).every(origin => first.includes(origin))).toBe(true);
  });
});

test.describe('PER-30, PER-85 the lists of one environment are not mixed with the other', () => {
  test.use({ disposableProfile: true });

  const label = (text: string) => ({ UserLocalizedLabel: { Label: text } });
  const table = (name: string) => ({ LogicalName: name, EntitySetName: `${name}s`, DisplayName: label(name) });
  const column = (name: string) => ({ LogicalName: name, AttributeType: 'String', DisplayName: label(name), IsValidForForm: true, IsValidForRead: true, AttributeOf: null });

  /** The entries of the list that is open under the field with this id. The list is filtered by the text in the field. */
  async function suggestions(window: Page, fieldId: string): Promise<string[]> {
    await window.locator(`#${fieldId}`).click();
    await expect(window.locator('hlm-autocomplete-item').first()).toBeVisible({ timeout: METADATA_WAIT });
    const names = await window.locator('hlm-autocomplete-item .logical-name').allInnerTexts();
    await window.keyboard.press('Escape');
    return names;
  }

  test('the tables and the columns shown after a switch are those of the active environment, and a return asks again', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    const second = sandbox.secondEnvironmentOrigins;
    const log = logRequests(window);

    // Each environment answers with a list of its own: the entries tell where the data came from
    const isFirst = (route: Route) => first.includes(originOf(route));
    await window.route(ENTITY_LIST, route => route.fulfill(jsonResponse(
      isFirst(route) ? [table('account'), table('account_first_only')] : [table('account'), table('account_second_only')])));
    await window.route(columnList('account'), route => route.fulfill(jsonResponse(
      isFirst(route) ? [column('name'), column('name_first_only')] : [column('name'), column('name_second_only')])));

    await waitForStart(window);
    // The app asks for the list of tables as it starts: drop that answer, so that the list below is the faked one
    const reloaded = window.waitForResponse(response => ENTITY_LIST.test(response.url()));
    await window.getByRole('button', { name: 'Reload metadata' }).click();
    await reloaded;
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    const lists = async () => {
      await treeRow(window, 'account').first().click();
      const tables = await suggestions(window, 'entity-name');
      await nodeRow(window, 'attribute').click();
      const columns = await suggestions(window, 'attribute-name');
      return { tables, columns };
    };

    expect(await lists()).toEqual({ tables: ['account', 'account_first_only'], columns: ['name', 'name_first_only'] });
    const entityListsOfFirst = () => requestsTo(log.since(), first).filter(address => ENTITY_LIST.test(address)).length;
    const askedOfFirst = entityListsOfFirst();
    expect(askedOfFirst).toBeGreaterThan(0);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    expect(await lists()).toEqual({ tables: ['account', 'account_second_only'], columns: ['name', 'name_second_only'] });
    expect(requestsTo(log.since(), second).filter(address => ENTITY_LIST.test(address)).length).toBeGreaterThan(0);

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    expect(await lists()).toEqual({ tables: ['account', 'account_first_only'], columns: ['name', 'name_first_only'] });
    expect(entityListsOfFirst(), 'the lists of the first environment were taken from the cache').toBeGreaterThan(askedOfFirst);
  });
});

test.describe('PER-183 the names the editor offers follow the environment', () => {
  test.use({ disposableProfile: true });

  const label = (text: string) => ({ UserLocalizedLabel: { Label: text } });
  const table = (name: string) => ({ LogicalName: name, EntitySetName: `${name}s`, DisplayName: label(name) });
  const column = (name: string) => ({ LogicalName: name, AttributeType: 'String', DisplayName: label(name), IsValidForForm: true, IsValidForRead: true, AttributeOf: null });

  test('the tables and the columns in the editor list are those of the active environment, also after a return', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    const isFirst = (route: Route) => first.includes(originOf(route));
    await window.route(ENTITY_LIST, route => route.fulfill(jsonResponse(
      isFirst(route) ? [table('account'), table('account_first_only')] : [table('account'), table('account_second_only')])));
    await window.route(columnList('account'), route => route.fulfill(jsonResponse(
      isFirst(route) ? [column('name'), column('name_first_only')] : [column('name'), column('name_second_only')])));

    await waitForStart(window);
    const reloaded = window.waitForResponse(response => ENTITY_LIST.test(response.url()));
    await window.getByRole('button', { name: 'Reload metadata' }).click();
    await reloaded;

    const text = '<fetch><entity name="account"><attribute name="name"/></entity></fetch>';
    const lists = async () => {
      await setEditorText(app, window, text);
      await openCompletionAt(window, '<fetch><entity name="account'.length);
      const tables = (await completionLabels(window)).filter(name => name.startsWith('account'));
      await openCompletionAt(window, '<fetch><entity name="account"><attribute name="name'.length);
      const columns = await completionLabels(window);
      return { tables, columns };
    };

    expect(await lists()).toEqual({ tables: ['account', 'account_first_only'], columns: ['name', 'name_first_only'] });

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    expect(await lists()).toEqual({ tables: ['account', 'account_second_only'], columns: ['name', 'name_second_only'] });

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    expect(await lists()).toEqual({ tables: ['account', 'account_first_only'], columns: ['name', 'name_first_only'] });
  });
});

test.describe('PER-85, PER-14 a switch while a query is running', () => {
  test.use({ disposableProfile: true });

  const paged = '<fetch count="1"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

  test('Execute is cancelled and the panel stays empty; Load more keeps the rows and works again after the return', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const held: Route[] = [];
    let hold: 'nothing' | 'first page' | 'second page' = 'nothing';

    // Dataverse is slow on purpose: the answer is held until the test lets it go
    await window.route(QUERY_REQUEST, route => {
      const isSecondPage = decodeURIComponent(route.request().url()).includes('page="2"');
      if ((hold === 'first page' && !isSecondPage) || (hold === 'second page' && isSecondPage)) {
        held.push(route);
      } else {
        void route.continue();
      }
    });

    await waitForStart(window);
    hold = 'first page';
    await loadQuery(app, window, SYSTEM_USERS);
    await executeButton(window).click();
    await openTab(window, 'Result');
    await expect.poll(() => held.length, { message: 'the query was not sent' }).toBe(1);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(window.locator('.no-data-message')).toContainText('No results available');
    await release(window, held);
    await expect(window.locator('.no-data-message')).toContainText('No results available');
    await expect(resultRows(window)).toHaveCount(0);
    await expect(window.locator('.error-message')).toHaveCount(0);
    await expect(window.getByRole('dialog')).toHaveCount(0);
    await expect(window.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(0);

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    hold = 'nothing';
    await openTab(window, 'Xml');
    await loadQuery(app, window, paged);
    await executeButton(window).click();
    await openTab(window, 'Result');
    await expect(resultRows(window)).toHaveCount(1, { timeout: 60_000 });
    const footer = window.locator('.footer-rows');
    await expect(footer, 'the query has no second page').toContainText('more are available');

    hold = 'second page';
    await window.getByRole('button', { name: 'Load more' }).click();
    await expect.poll(() => held.length, { message: 'the second page was not asked for' }).toBe(1);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await release(window, held);
    await expect(resultRows(window)).toHaveCount(1);
    await expect(footer).toContainText('Environment changed: run the query again to load the rest');
    await expect(window.getByRole('button', { name: 'Load more' })).toHaveCount(0);

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    hold = 'nothing';
    const loadMore = window.getByRole('button', { name: 'Load more' });
    await expect(loadMore).toBeVisible();
    await loadMore.click();
    await expect(resultRows(window)).toHaveCount(2, { timeout: 60_000 });
  });
});

test.describe('PER-134, PER-100 the checks on a table name and on columns follow the environment', () => {
  test.use({ disposableProfile: true });

  /** The tables that exist only on the first environment, read from the lists the app loads: nothing is created or changed. */
  function recordTableLists(window: Page): (origins: string[]) => Set<string> | undefined {
    const lists = new Map<string, Set<string>>();
    window.on('response', async response => {
      if (ENTITY_LIST.test(response.url())) {
        const body = await response.json().catch(() => null) as { value?: { LogicalName: string }[] } | null;
        lists.set(new URL(response.url()).origin, new Set((body?.value ?? []).map(entity => entity.LogicalName)));
      }
    });
    return origins => origins.map(origin => lists.get(origin)).find(list => list);
  }

  test('a table of the first environment is not found on the second, found again on return, and a late answer of the first one changes nothing', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    const listOf = recordTableLists(window);
    const held: Route[] = [];
    let holdFirst = false;
    await window.route(ENTITY_LIST, route => {
      if (holdFirst && first.includes(originOf(route))) {
        held.push(route);
      } else {
        void route.continue();
      }
    });

    await waitForStart(window);
    await loadQuery(app, window, SYSTEM_USERS);
    await expect.poll(() => listOf(first), { message: 'the list of tables of the first environment was not loaded', timeout: METADATA_WAIT }).toBeTruthy();
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect.poll(() => listOf(sandbox.secondEnvironmentOrigins), { message: 'the list of tables of the second environment was not loaded', timeout: METADATA_WAIT }).toBeTruthy();

    const onlyOnFirst = [...listOf(first)].filter(name => !listOf(sandbox.secondEnvironmentOrigins).has(name));
    const onlyOnFirstTable = onlyOnFirst.find(name => !name.includes('_')) ?? onlyOnFirst[0];
    test.skip(!onlyOnFirstTable, 'The two environments have the same tables, so there is no table that only the first one has.');

    await loadQuery(app, window, `<fetch top="1"><entity name="${onlyOnFirstTable}"/></fetch>`);
    const entity = treeRow(window, onlyOnFirstTable).first();
    await expect(errorIcon(entity)).toBeVisible({ timeout: METADATA_WAIT });
    expect(await errorText(window, entity)).toMatch(/not found/i);

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    await expect(errorIcon(entity)).toHaveCount(0, { timeout: METADATA_WAIT });

    // The list of the first environment is slow, the second one is picked meanwhile: the late answer must not win
    holdFirst = true;
    await window.getByRole('button', { name: 'Reload metadata' }).click();
    await expect.poll(() => held.length, { message: 'the list was not asked for again' }).toBeGreaterThan(0);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(errorIcon(entity)).toBeVisible({ timeout: METADATA_WAIT });
    await release(window, held);
    await expect(errorIcon(entity)).toBeVisible();
    expect(await errorText(window, entity)).toMatch(/not found/i);
  });

  test('a check that could not be made is made again after a switch, without a change in the field', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    let failTables = true;
    let failColumns = false;
    await window.route(ENTITY_LIST, route => failTables && first.includes(originOf(route)) ? route.abort('failed') : route.continue());
    await window.route(columnList('systemuser'), route => failColumns && first.includes(originOf(route)) ? route.abort('failed') : route.continue());

    await waitForStart(window);
    // The list may already be loaded when the route is set: ask for it again, and fail
    await dismissErrorDialog(window);
    await window.getByRole('button', { name: 'Reload metadata' }).click();
    await dismissErrorDialog(window);
    await loadQuery(app, window, SYSTEM_USERS);
    const entity = treeRow(window, 'systemuser').first();
    await expect(errorIcon(entity)).toBeVisible({ timeout: METADATA_WAIT });
    await dismissErrorDialog(window);
    expect(await errorText(window, entity)).toMatch(/Could not check/i);

    failTables = false;
    await dismissErrorDialog(window);
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(errorIcon(entity)).toHaveCount(0, { timeout: METADATA_WAIT });

    failColumns = true;
    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    const attribute = nodeRow(window, 'attribute');
    await expect(errorIcon(attribute)).toBeVisible({ timeout: METADATA_WAIT });
    await dismissErrorDialog(window);
    expect(await errorText(window, attribute)).toMatch(/Could not check/i);

    await dismissErrorDialog(window);
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(errorIcon(attribute)).toHaveCount(0, { timeout: METADATA_WAIT });
  });
});
