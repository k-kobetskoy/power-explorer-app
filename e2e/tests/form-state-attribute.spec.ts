import { ElectronApplication, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { STEP_WAIT, expectXml, parseByMouse, stepUntil, typeAndExpectKept, watchView } from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>';

const column = (window: Page) => field(window, 'attribute-name');
const alias = (window: Page) => field(window, 'attribute-alias');
const attributeRow = (window: Page) => nodeRow(window, 'attribute');

async function openAttribute(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await attributeRow(window).click();
  await expect(column(window)).toHaveValue('name');
}

test.describe('PER-240 the attribute form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element of every text field', async ({ app, window }) => {
    await openAttribute(app, window);

    await typeAndExpectKept(window, column(window),
      { start: 'accountnmber', middle: 'u', tail: 4, written: text => `<attribute name="${text}"` });
    // The open list of the column lies over the Alias field
    await column(window).press('Tab');
    await typeAndExpectKept(window, alias(window), { start: 'totl', middle: 'a', tail: 1, written: text => `alias="${text}"` });
  });

  // Execute with the keyboard: execute-parse-shortcuts.spec.ts
  test('values typed right before Parse stay', async ({ app, window }) => {
    await openAttribute(app, window);

    await column(window).fill('accountnumber');
    await parseByMouse(window);
    await expectXml(window, '<attribute name="accountnumber"');
    await expect(column(window)).toHaveValue('accountnumber');

    await alias(window).fill('typed_last');
    await parseByMouse(window);
    await expectXml(window, 'alias="typed_last"');
    await expect(alias(window)).toHaveValue('typed_last');
  });

  // The alias before another node: metadata-validators.spec.ts, PER-139
  test('a column typed right before another node is selected stays', async ({ app, window }) => {
    await openAttribute(app, window);

    await column(window).fill('accountnumber');
    await treeRow(window, 'account').first().click();

    await expectXml(window, '<attribute name="accountnumber"');
    await attributeRow(window).click();
    await expect(column(window)).toHaveValue('accountnumber');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openAttribute(app, window);
    const columnShows = (name: string) => async () => {
      await expect(column(window)).toHaveValue(name, STEP_WAIT);
      await expectXml(window, `<attribute name="${name}"`, STEP_WAIT);
    };

    await column(window).fill('accountnumber');
    await columnShows('accountnumber')();
    await stepUntil(window, 'undo', columnShows('name'));
    await stepUntil(window, 'redo', columnShows('accountnumber'));

    await alias(window).fill('total');
    await expectXml(window, 'alias="total"');
    await stepUntil(window, 'undo', () => expect(alias(window)).toHaveValue('', STEP_WAIT));
    await stepUntil(window, 'redo', () => expect(alias(window)).toHaveValue('total', STEP_WAIT));
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openAttribute(app, window);
    const link = nodeRow(window, 'link entity');
    await link.locator('.expand-icon').click();
    const expectView = await watchView(window, link, treeRow(window, 'fullname'));

    await alias(window).fill('total');
    await expectView('alias="total"');

    await stepUntil(window, 'undo', async () => {
      await expect(alias(window)).toHaveValue('', STEP_WAIT);
      await expectView('<attribute name="name"', STEP_WAIT);
    });
  });
});
