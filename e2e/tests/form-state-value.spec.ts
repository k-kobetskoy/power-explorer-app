import { ElectronApplication, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { STEP_WAIT, executedQuery, expectXml, parseByMouse, stepUntil, typeAndExpectKept, watchView } from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity>' +
  '<filter><condition attribute="name" operator="in"><value>alpha</value></condition></filter></entity></fetch>';

const value = (window: Page) => field(window, 'value-text');
const valueRow = (window: Page) => nodeRow(window, 'value');

async function openValue(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await valueRow(window).click();
  await expect(value(window)).toHaveValue('alpha');
}

test.describe('PER-240 the value form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element', async ({ app, window }) => {
    await openValue(app, window);

    await typeAndExpectKept(window, value(window), { start: 'gama', middle: 'm', tail: 2, written: text => `<value>${text}</value>` });
  });

  test('a value typed right before Execute is sent', async ({ app, window }) => {
    await openValue(app, window);

    await value(window).fill('typed_last');

    expect(await executedQuery(window)).toContain('<value>typed_last</value>');
  });

  test('a value typed right before Parse stays', async ({ app, window }) => {
    await openValue(app, window);

    await value(window).fill('typed_last');
    await parseByMouse(window);

    await expectXml(window, '<value>typed_last</value>');
    await expect(value(window)).toHaveValue('typed_last');
  });

  test('a value typed right before another node is selected stays', async ({ app, window }) => {
    await openValue(app, window);

    await value(window).fill('typed_last');
    await treeRow(window, 'account').first().click();

    await expectXml(window, '<value>typed_last</value>');
    await valueRow(window).click();
    await expect(value(window)).toHaveValue('typed_last');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openValue(app, window);
    const shows = (text: string) => async () => {
      await expect(value(window)).toHaveValue(text, STEP_WAIT);
      await expectXml(window, `<value>${text}</value>`, STEP_WAIT);
    };

    await value(window).fill('typed_last');
    await shows('typed_last')();

    await stepUntil(window, 'undo', shows('alpha'));
    await stepUntil(window, 'redo', shows('typed_last'));
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openValue(app, window);
    const link = nodeRow(window, 'link entity');
    await link.locator('.expand-icon').click();
    const expectView = await watchView(window, link, treeRow(window, 'fullname'));

    await value(window).fill('typed_last');
    await expectView('<value>typed_last</value>');

    await stepUntil(window, 'undo', async () => {
      await expect(value(window)).toHaveValue('alpha', STEP_WAIT);
      await expectView('<value>alpha</value>', STEP_WAIT);
    });
  });
});
