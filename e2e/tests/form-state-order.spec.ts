import { ElectronApplication, Page } from '@playwright/test';
import { errorIcon, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import {
  METADATA_WAIT, STEP_WAIT, executeButton, executedQuery, expectNoRedField, expectXml, parseByMouse, stepUntil, typeAndExpectKept, watchView
} from '../support/form-state';

const link = '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity>';
const query = `<fetch top="3"><entity name="account"><attribute name="name"/><order attribute="name"/>${link}</entity></fetch>`;

const column = (window: Page) => field(window, 'order-attribute');
const descending = (window: Page) => window.locator('#descending-checkbox');
const orderRow = (window: Page) => nodeRow(window, 'order');

async function openOrder(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await orderRow(window).click();
  await expect(column(window)).toHaveValue('name');
}

test.describe('PER-240 the order form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element', async ({ app, window }) => {
    await openOrder(app, window);

    await typeAndExpectKept(window, column(window),
      { start: 'accountnmber', middle: 'u', tail: 4, written: text => `<order attribute="${text}"` });
  });

  test('a column typed right before Execute is sent', async ({ app, window }) => {
    await openOrder(app, window);

    await column(window).fill('accountnumber');

    expect(await executedQuery(window)).toContain('<orderattribute="accountnumber"/>');
  });

  test('a column typed right before Parse stays', async ({ app, window }) => {
    await openOrder(app, window);

    await column(window).fill('accountnumber');
    await parseByMouse(window);

    await expectXml(window, '<order attribute="accountnumber"');
    await expect(column(window)).toHaveValue('accountnumber');
  });

  test('a column typed right before another node is selected stays', async ({ app, window }) => {
    await openOrder(app, window);

    await column(window).fill('accountnumber');
    await treeRow(window, 'account').first().click();

    await expectXml(window, '<order attribute="accountnumber"');
    await orderRow(window).click();
    await expect(column(window)).toHaveValue('accountnumber');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openOrder(app, window);
    const columnShows = (name: string) => async () => {
      await expect(column(window)).toHaveValue(name, STEP_WAIT);
      await expectXml(window, `<order attribute="${name}"`, STEP_WAIT);
    };
    const descendingShows = (checked: boolean) => () => expect(descending(window)).toHaveAttribute('aria-checked', String(checked), STEP_WAIT);

    await column(window).fill('accountnumber');
    await columnShows('accountnumber')();
    await stepUntil(window, 'undo', columnShows('name'));
    await stepUntil(window, 'redo', columnShows('accountnumber'));

    await descending(window).click();
    await expectXml(window, 'descending="true"');
    await stepUntil(window, 'undo', descendingShows(false));
    await stepUntil(window, 'redo', descendingShows(true));
  });

  test('a new order has no red field, and Execute follows its column', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="account"><attribute name="name"/></entity></fetch>');
    await expect(executeButton(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add order' }).click();

    await expect(column(window)).toBeVisible();
    // The check of the new node has run: the tree and Execute say so, the fields wait for the user
    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(executeButton(window)).toBeDisabled();
    await expectNoRedField(window);

    await column(window).fill('name');
    await expect(errorIcon(orderRow(window))).toHaveCount(0);
    await expect(executeButton(window)).toBeEnabled();
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openOrder(app, window);
    const linkRow = nodeRow(window, 'link entity');
    await linkRow.locator('.expand-icon').click();
    const expectView = await watchView(window, linkRow, treeRow(window, 'fullname'));

    await column(window).fill('accountnumber');
    await expectView('<order attribute="accountnumber"');

    await stepUntil(window, 'undo', async () => {
      await expect(column(window)).toHaveValue('name', STEP_WAIT);
      await expectView('<order attribute="name"', STEP_WAIT);
    });
  });
});
