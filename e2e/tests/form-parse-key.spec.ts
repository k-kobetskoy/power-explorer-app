import { ElectronApplication, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { METADATA_WAIT, expectXml } from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity>' +
  '<filter><condition attribute="name" operator="in"><value>one</value></condition></filter></entity></fetch>';

async function open(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, 'fullname').first()).toBeVisible({ timeout: METADATA_WAIT });
}

/**
 * The key leaves the focus in the field, unlike a click on Parse. A name field applies its text on the Enter of the
 * key itself; the list of values does not, so only the blur before the parse keeps its text.
 */
async function parseByKey(window: Page): Promise<void> {
  await window.keyboard.press('Control+Shift+Enter');
  // The keys, then what they did. A failed parse says "Parse cancelled"
  await expect(window.getByTestId('shortcut-hint')).toHaveText(/Parse\s*$/);
}

test.describe('PER-248 the Parse key keeps what was typed in the form', () => {
  test('a name typed in Entity of the entity', async ({ app, window }) => {
    await open(app, window);
    await window.getByRole('treeitem').nth(1).click();
    const entity = field(window, 'entity-name');
    await expect(entity).toHaveValue('account');

    await entity.fill('contact');
    await expect(entity).toBeFocused();
    await expectXml(window, '<entity name="account">');
    await parseByKey(window);

    await expectXml(window, '<entity name="contact">');
    await expect(entity).toHaveValue('contact');
  });

  test('a name typed in Entity of a link-entity', async ({ app, window }) => {
    await open(app, window);
    await nodeRow(window, 'link entity').click();
    const entity = field(window, 'link-entity-name');
    await expect(entity).toHaveValue('contact');

    await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'All entities' }).click();
    await entity.fill('task');
    await expect(entity).toBeFocused();
    await expectXml(window, '<link-entity name="contact"');
    await parseByKey(window);

    await expectXml(window, '<link-entity name="task"');
    await expect(entity).toHaveValue('task');
  });

  test('a value typed in the list of the In operator', async ({ app, window }) => {
    await open(app, window);
    await nodeRow(window, 'condition').click();
    const values = field(window, 'multi-values');
    await expect(values).toBeVisible({ timeout: METADATA_WAIT });

    await values.fill('two');
    await expect(values).toBeFocused();
    await expectXml(window, '<value>one</value></condition>');
    await parseByKey(window);

    await expectXml(window, '<value>one</value><value>two</value>');
  });
});
