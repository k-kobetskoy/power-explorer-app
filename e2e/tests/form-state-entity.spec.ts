import { ElectronApplication, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import {
  STEP_WAIT, expectSameFocusedElement, expectXml, parseByMouse, stepUntil, typeAndExpectKept, watchView
} from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>';

const entity = (window: Page) => field(window, 'entity-name');
const entityRow = (window: Page) => window.getByRole('treeitem').nth(1);

async function openEntity(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await entityRow(window).click();
  await expect(entity(window)).toHaveValue('account');
}

test.describe('PER-240 the entity form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element, also after Enter', async ({ app, window }) => {
    await openEntity(app, window);

    const element = await typeAndExpectKept(window, entity(window), { start: 'cotact', middle: 'n', tail: 4 });
    await entity(window).press('Enter');

    await expectXml(window, '<entity name="contact">');
    await expect(entity(window)).toHaveValue('contact');
    await expectSameFocusedElement(element);
  });

  // Execute with a name that is typed and not applied: form-errors.spec.ts
  test('a name typed right before Parse stays', async ({ app, window }) => {
    await openEntity(app, window);

    await entity(window).fill('contact');
    await parseByMouse(window);

    await expectXml(window, '<entity name="contact">');
    await expect(entity(window)).toHaveValue('contact');
  });

  test('a name typed right before another node is selected stays', async ({ app, window }) => {
    await openEntity(app, window);

    await entity(window).fill('contact');
    await window.getByRole('treeitem').first().click();

    await expectXml(window, '<entity name="contact">');
    await entityRow(window).click();
    await expect(entity(window)).toHaveValue('contact');
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openEntity(app, window);
    const shows = (name: string) => async () => {
      await expect(entity(window)).toHaveValue(name, STEP_WAIT);
      await expectXml(window, `<entity name="${name}">`, STEP_WAIT);
    };

    await entity(window).fill('contact');
    await entity(window).press('Enter');
    await shows('contact')();

    await stepUntil(window, 'undo', shows('account'));
    await stepUntil(window, 'redo', shows('contact'));
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openEntity(app, window);
    const link = nodeRow(window, 'link entity');
    await link.locator('.expand-icon').click();
    const expectView = await watchView(window, link, treeRow(window, 'fullname'));

    await entity(window).fill('contact');
    await entity(window).press('Enter');
    await expectView('<entity name="contact"');

    await stepUntil(window, 'undo', async () => {
      await expect(entity(window)).toHaveValue('account', STEP_WAIT);
      await expectView('<entity name="account"', STEP_WAIT);
    });
  });
});
