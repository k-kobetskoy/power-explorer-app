import { ElectronApplication, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import {
  STEP_WAIT, executedQuery, expectXml, parseByMouse, stepUntil, typeAndExpectKept, watchView
} from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>';

const fetchRow = (window: Page) => window.getByRole('treeitem').first();
const top = (window: Page) => field(window, 'root-top');

async function openFetch(app: ElectronApplication, window: Page, xml = query): Promise<void> {
  await loadQuery(app, window, xml);
  await fetchRow(window).click();
  await expect(top(window)).toBeVisible();
}

test.describe('PER-240 the fetch form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element of every text field', async ({ app, window }) => {
    await openFetch(app, window);

    await typeAndExpectKept(window, top(window), { start: '15', middle: '0', tail: 1, written: text => `top="${text}"` });
    await typeAndExpectKept(window, field(window, 'root-page-size'), { start: '25', middle: '0', tail: 1, written: text => `count="${text}"` });
    await typeAndExpectKept(window, field(window, 'root-page'), { start: '13', middle: '0', tail: 1, written: text => `page="${text}"` });

    await window.getByRole('button', { name: 'Advanced Options' }).click();
    await typeAndExpectKept(window, field(window, 'root-paging-cookie'),
      { start: 'cookie', middle: 'xx', tail: 3, written: text => `paging-cookie="${text}"` });
  });

  test('a value typed right before Execute is sent', async ({ app, window }) => {
    await openFetch(app, window);

    await top(window).fill('4');

    expect(await executedQuery(window)).toContain('<fetchtop="4">');
  });

  test('a value typed right before Parse stays', async ({ app, window }) => {
    await openFetch(app, window);

    await top(window).fill('6');
    await parseByMouse(window);

    await expectXml(window, '<fetch top="6">');
    await expect(top(window)).toHaveValue('6');
  });

  test('a value typed right before another node is selected stays', async ({ app, window }) => {
    await openFetch(app, window);

    await top(window).fill('7');
    await treeRow(window, 'account').first().click();

    await expectXml(window, '<fetch top="7">');
    await fetchRow(window).click();
    await expect(top(window)).toHaveValue('7');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openFetch(app, window);
    const distinct = window.locator('#distinct-checkbox');
    const shows = (value: string) => async () => {
      await expect(top(window)).toHaveValue(value, STEP_WAIT);
      await expectXml(window, `<fetch top="${value}"`, STEP_WAIT);
    };

    await top(window).fill('5');
    await shows('5')();
    await stepUntil(window, 'undo', shows('3'));
    await stepUntil(window, 'redo', shows('5'));

    await distinct.click();
    await expect(distinct).toHaveAttribute('aria-checked', 'true');
    await stepUntil(window, 'undo', () => expect(distinct).toHaveAttribute('aria-checked', 'false', STEP_WAIT));
    await stepUntil(window, 'redo', () => expect(distinct).toHaveAttribute('aria-checked', 'true', STEP_WAIT));
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openFetch(app, window);
    const link = nodeRow(window, 'link entity');
    await link.locator('.expand-icon').click();
    const expectView = await watchView(window, link, treeRow(window, 'fullname'));

    await top(window).fill('5');
    await expectView('<fetch top="5"');

    await stepUntil(window, 'undo', async () => {
      await expect(top(window)).toHaveValue('3', STEP_WAIT);
      await expectView('<fetch top="3"', STEP_WAIT);
    });
  });
});
