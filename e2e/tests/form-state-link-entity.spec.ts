import { ElectronApplication, Page } from '@playwright/test';
import { errorIcon, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import {
  METADATA_WAIT, STEP_WAIT, executeButton, executedQuery, expectNoRedField, expectSameFocusedElement, expectXml, parseByMouse,
  stepUntil, typeAndExpectKept, watchView
} from '../support/form-state';

const query = (content: string) => '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c">${content}</link-entity></entity></fetch>`;
const withColumn = query('<attribute name="fullname"/>');

const entity = (window: Page) => field(window, 'link-entity-name');
const from = (window: Page) => field(window, 'link-from-attribute');
const to = (window: Page) => field(window, 'link-to-attribute');
const alias = (window: Page) => field(window, 'link-alias');
const linkRow = (window: Page) => nodeRow(window, 'link entity');
const allEntities = (window: Page) => window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'All entities' });

async function openLink(app: ElectronApplication, window: Page, xml = withColumn): Promise<void> {
  await loadQuery(app, window, xml);
  await linkRow(window).click();
  await expect(entity(window)).toHaveValue('contact');
}

/** Types the entity into the list of all entities, where the text names one entity and no relationship. */
async function fillEntity(window: Page, name: string): Promise<void> {
  await allEntities(window).click();
  await entity(window).fill(name);
}

test.describe('PER-240 the link-entity form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element of every text field', async ({ app, window }) => {
    await openLink(app, window);

    await typeAndExpectKept(window, alias(window), { start: 'lnk', middle: 'i', tail: 2, written: text => `alias="${text}"` });
    await typeAndExpectKept(window, from(window), { start: 'acountid', middle: 'c', tail: 6, written: text => `from="${text}"` });
    await typeAndExpectKept(window, to(window),
      { start: 'primarycontctid', middle: 'a', tail: 4, written: text => `to="${text}"` });

    await allEntities(window).click();
    const element = await typeAndExpectKept(window, entity(window), { start: 'tsk', middle: 'a', tail: 2 });
    await entity(window).press('Enter');
    await expectXml(window, '<link-entity name="task"');
    await expect(entity(window)).toHaveValue('task');
    await expectSameFocusedElement(element);
  });

  test('values typed right before Execute are sent', async ({ app, window }) => {
    await openLink(app, window, query(''));

    await alias(window).fill('typed_last');
    expect(await executedQuery(window)).toContain('alias="typed_last"');

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await from(window).fill('accountid');
    expect(await executedQuery(window)).toContain('from="accountid"');

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await fillEntity(window, 'task');
    expect(await executedQuery(window)).toContain('<link-entityname="task"');
  });

  test('values typed right before Parse stay', async ({ app, window }) => {
    await openLink(app, window);

    await alias(window).fill('typed_last');
    await parseByMouse(window);
    await expectXml(window, 'alias="typed_last"');
    await expect(alias(window)).toHaveValue('typed_last');

    await from(window).fill('accountid');
    await parseByMouse(window);
    await expectXml(window, 'from="accountid"');
    await expect(from(window)).toHaveValue('accountid');

    await fillEntity(window, 'task');
    await parseByMouse(window);
    await expectXml(window, '<link-entity name="task"');
    await expect(entity(window)).toHaveValue('task');
  });

  test('values typed right before another node is selected stay', async ({ app, window }) => {
    const leave = () => treeRow(window, 'account').first().click();
    await openLink(app, window);

    await alias(window).fill('typed_last');
    await leave();
    await expectXml(window, 'alias="typed_last"');
    await linkRow(window).click();
    await expect(alias(window)).toHaveValue('typed_last');

    await from(window).fill('accountid');
    await leave();
    await expectXml(window, 'from="accountid"');
    await linkRow(window).click();
    await expect(from(window)).toHaveValue('accountid');

    await fillEntity(window, 'task');
    await leave();
    await expectXml(window, '<link-entity name="task"');
    await linkRow(window).click();
    await expect(entity(window)).toHaveValue('task');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openLink(app, window);
    const aliasShows = (text: string) => async () => {
      await expect(alias(window)).toHaveValue(text, STEP_WAIT);
      await expectXml(window, `alias="${text}"`, STEP_WAIT);
    };
    const entityShows = (name: string, column: string) => async () => {
      await expect(entity(window)).toHaveValue(name, STEP_WAIT);
      await expect(from(window)).toHaveValue(column, STEP_WAIT);
      await expectXml(window, `<link-entity name="${name}"`, STEP_WAIT);
    };

    await alias(window).fill('typed_last');
    await aliasShows('typed_last')();
    await stepUntil(window, 'undo', aliasShows('c'));
    await stepUntil(window, 'redo', aliasShows('typed_last'));

    await from(window).fill('accountid');
    await expectXml(window, 'from="accountid"');
    await stepUntil(window, 'undo', () => expect(from(window)).toHaveValue('parentcustomerid', STEP_WAIT));
    await stepUntil(window, 'redo', () => expect(from(window)).toHaveValue('accountid', STEP_WAIT));

    await fillEntity(window, 'task');
    await entity(window).press('Enter');
    await expectXml(window, '<link-entity name="task"');
    await stepUntil(window, 'undo', entityShows('contact', 'accountid'));
    await stepUntil(window, 'redo', entityShows('task', ''));
  });

  test('a new link-entity has no red field, and Execute follows its entity', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="account"><attribute name="name"/></entity></fetch>');
    await expect(executeButton(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add link' }).click();

    await expect(entity(window)).toBeVisible();
    // The check of the new node has run: the tree and Execute say so, the fields wait for the user
    await expect(errorIcon(linkRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(executeButton(window)).toBeDisabled();
    await expectNoRedField(window);

    await fillEntity(window, 'contact');
    await entity(window).press('Enter');
    await expect(errorIcon(linkRow(window))).toHaveCount(0);
    await expect(executeButton(window)).toBeEnabled();
  });

  test('an edit and Undo keep the collapsed link-entity and the marked node', async ({ app, window }) => {
    await openLink(app, window);
    const link = linkRow(window);
    await link.locator('.expand-icon').click();
    const expectView = await watchView(window, link, treeRow(window, 'fullname'));

    await alias(window).fill('typed_last');
    await expectView('alias="typed_last"');

    await stepUntil(window, 'undo', async () => {
      await expect(alias(window)).toHaveValue('c', STEP_WAIT);
      await expectView('alias="c"', STEP_WAIT);
    });
  });
});
