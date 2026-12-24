import { Page, Route } from '@playwright/test';
import { loadQuery, runSystemUserQuery, treeRow } from '../support/builder';
import { editorText } from '../support/editor';
import { CONNECT_WAIT, availableEnvironments, environmentLabel } from '../support/environments';
import { expect, refusedExternalLinks, test } from '../support/fixtures';
import { QUERY_REQUEST, logRequests } from '../support/requests';
import { activeTab, environmentName, expectEnvironment, openSessionMenu, signOut, tabs } from '../support/tabs';

const USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const UNITS = '<fetch top="3"><entity name="businessunit"><attribute name="name"/></entity></fetch>';

const newTabButton = (window: Page) => window.getByRole('button', { name: 'New tab', exact: true });
const startScreen = (window: Page) => window.locator('app-start-screen');
const resultRows = (window: Page) => window.locator('tr.result-row');
const openView = (window: Page, name: 'Xml' | 'Result') => window.locator('button.view-tab', { hasText: name }).click();

/** Opens a tab for the account that is signed in and connects it to the environment */
async function newTabOn(window: Page, origin: string, name: string): Promise<void> {
  await newTabButton(window).click();
  await startScreen(window).getByRole('list', { name: 'Signed in' }).getByRole('button').first().click();

  const section = await availableEnvironments(startScreen(window));
  const entry = section.getByRole('listitem').filter({ hasText: environmentLabel(origin) }).first();
  if (await entry.count() === 0 || /\(disabled\)/.test(await entry.innerText())) {
    test.skip(true, `The ${name} is not offered to the signed-in account.`);
  }
  await entry.getByRole('button', { name: environmentLabel(origin) }).click();

  await expect(startScreen(window)).toHaveCount(0, { timeout: CONNECT_WAIT });
  await expectEnvironment(window);
}

test.describe('PER-287 several tabs', () => {
  test.use({ disposableProfile: true });

  test('each tab has its own query; a result arrives in a hidden tab, and Execute and Undo act on the tab on screen', async ({ app, window, sandbox }) => {
    let hold = false;
    const held: Route[] = [];
    await window.route(QUERY_REQUEST, route => {
      if (hold) {
        held.push(route);
      } else {
        void route.continue();
      }
    });
    const log = logRequests(window);
    const queries = (mark: number) => log.since(mark).filter(address => QUERY_REQUEST.test(address));

    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    hold = true;
    await window.getByRole('button', { name: 'Execute' }).click();
    await expect.poll(() => held.length, { message: 'the query was not sent' }).toBe(1);
    hold = false;

    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await expect(tabs(window)).toHaveCount(2);
    await expect(treeRow(window, 'systemuser')).toHaveCount(0);
    const spinner = window.locator('app-tab-strip .tab-spinner');
    await expect(spinner).toHaveCount(1);

    // The answer of the first tab comes while the second one is on screen
    await held[0].continue();
    await expect(spinner).toHaveCount(0, { timeout: CONNECT_WAIT });
    await expect(resultRows(window)).toHaveCount(0);

    await loadQuery(app, window, UNITS);
    const beforeExecute = log.mark();
    await window.getByRole('button', { name: 'Execute' }).click();
    await openView(window, 'Result');
    await expect(resultRows(window).first()).toBeVisible({ timeout: CONNECT_WAIT });
    expect(queries(beforeExecute).length, 'Execute ran once, for the tab on screen').toBe(1);
    expect(queries(beforeExecute)[0]).toContain('/businessunits?');

    await openView(window, 'Xml');
    await treeRow(window, 'businessunit').first().click();
    await window.keyboard.press('ControlOrMeta+Z');
    await expect(treeRow(window, 'businessunit')).toHaveCount(0);

    await tabs(window).first().click();
    await expect(treeRow(window, 'systemuser').first()).toBeVisible();
    await openView(window, 'Result');
    await expect(resultRows(window).first()).toBeVisible();
    await openView(window, 'Xml');
    expect(await editorText(window)).toContain('systemuser');
    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });

  test('the keys open, switch and close tabs, and closing the last one leaves a new tab', async ({ app, window }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);

    await window.keyboard.press('Control+t');
    await expect(startScreen(window)).toBeVisible();
    await expect(tabs(window)).toHaveCount(2);
    await expect(environmentName(window)).toHaveText('New tab');

    await window.keyboard.press('Control+1');
    await expect(treeRow(window, 'systemuser').first()).toBeVisible();
    await window.keyboard.press('Control+Tab');
    await expect(startScreen(window)).toBeVisible();
    await window.keyboard.press('Control+Shift+Tab');
    await expect(startScreen(window)).toHaveCount(0);

    await window.keyboard.press('Control+9');
    await window.keyboard.press('Control+w');
    await expect(tabs(window)).toHaveCount(1);
    await expect(treeRow(window, 'systemuser').first()).toBeVisible();

    await window.keyboard.press('Control+w');
    await expect(tabs(window)).toHaveCount(1);
    await expect(environmentName(window)).toHaveText('New tab');
    await expect(startScreen(window)).toBeVisible();
    await expect(activeTab(window)).toHaveCount(1);
  });

  test('signing one tab out leaves the other one of the same account signed in', async ({ app, window, sandbox }) => {
    await expectEnvironment(window);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');

    await signOut(window);
    await tabs(window).first().click();

    await runSystemUserQuery(app, window);
    const menu = await openSessionMenu(window);
    await expect(menu.getByRole('menuitem', { name: 'Sign out of this tab' })).toBeVisible();
    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });

  test('a start screen left in a hidden tab drops an account that was signed out meanwhile', async ({ window }) => {
    await expectEnvironment(window);
    await newTabButton(window).click();
    const accounts = startScreen(window).getByRole('list', { name: 'Signed in' }).getByRole('button');
    await expect(accounts.first()).toBeVisible();
    const before = await accounts.count();

    await tabs(window).first().click();
    await signOut(window);
    await tabs(window).nth(1).click();

    await expect(accounts).toHaveCount(before - 1);
  });

  test('two tabs on two environments send their requests each to its own', async ({ app, window, network, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const wentOnlyTo = async (origins: string[]) => {
      await expect.poll(() => network.requestedOrigins().length, { message: 'no request reached Dataverse' }).toBeGreaterThan(0);
      expect(network.requestedOrigins().filter(origin => !origins.includes(origin)), 'a request went to the other environment').toEqual([]);
    };

    await expectEnvironment(window);
    const firstName = await environmentName(window).innerText();
    await runSystemUserQuery(app, window);
    await newTabOn(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(environmentName(window)).not.toHaveText(firstName);

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(sandbox.secondEnvironmentOrigins);

    await tabs(window).first().click();
    await expect(environmentName(window)).toHaveText(firstName);
    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(sandbox.environmentOrigins);
    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });
});
