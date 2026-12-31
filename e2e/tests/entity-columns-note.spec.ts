import { Locator, Page } from '@playwright/test';
import { errorIcon, loadQuery, nodeRow, selectRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const note = (window: Page): Locator => window.locator('#entity-columns-note');
const treeErrors = (window: Page): Locator => window.locator('.tree-row .error-icon');

/** The first Tab goes to the clear button, which is part of the field; the second one leaves it and commits the text. */
async function changeEntity(field: Locator, name: string): Promise<void> {
  await field.click();
  await field.fill(name);
  await field.press('Tab');
  await field.page().keyboard.press('Tab');
  await expect(field).toHaveValue(name);
}

/** Leaving the Entity of a link-entity focuses From, whose list opens upwards and covers Entity. */
async function closeFromList(window: Page): Promise<void> {
  const from = window.locator('#link-from-attribute');
  await expect(from).toHaveAttribute('aria-expanded', 'true');
  await from.press('Escape');
  await expect(from).toHaveAttribute('aria-expanded', 'false');
}

async function deleteNode(window: Page, row: Locator): Promise<void> {
  await row.click();
  await window.locator('.tree-row.selected').getByRole('button', { name: 'Delete node' }).click();
}

test.describe('PER-143 the form of an entity says how many nodes use columns it does not have', () => {
  const ACCOUNT_QUERY = '<fetch top="5"><entity name="account"><attribute name="name"/><order attribute="name"/>'
    + '<filter><condition attribute="name" operator="eq" value="x"/></filter></entity></fetch>';

  test('Entity: changing account to contact warns about three nodes, changing it back clears the note', async ({ app, window }) => {
    await loadQuery(app, window, ACCOUNT_QUERY);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await selectRow(window, 'account');
    const entity = window.locator('#entity-name');
    await expect(entity).toHaveValue('account');
    await expect(note(window)).toHaveCount(0);
    await expect(entity).not.toHaveAttribute('aria-describedby', /entity-columns-note/);

    await changeEntity(entity, 'contact');

    await expect(note(window)).toHaveText('3 nodes use columns that contact does not have. They are marked as errors in the tree.',
      { timeout: METADATA_WAIT });
    await expect(entity).toHaveAttribute('aria-describedby', 'entity-columns-note');
    await expect(entity).not.toHaveAttribute('aria-invalid', 'true');
    await expect(window.locator('.fl-invalid')).toHaveCount(0);
    await expect(errorIcon(nodeRow(window, 'attribute'))).toBeVisible();
    await expect(errorIcon(nodeRow(window, 'order'))).toBeVisible();
    await expect(errorIcon(nodeRow(window, 'condition'))).toBeVisible();
    await expect(execute(window)).toBeDisabled();
    // Nothing is removed or cleared
    const xml = withoutWhitespace(await editorText(window));
    expect(xml).toContain('<attributename="name"');
    expect(xml).toContain('<orderattribute="name"');
    expect(xml).toContain('<conditionattribute="name"');

    await changeEntity(entity, 'account');

    await expect(note(window)).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(entity).not.toHaveAttribute('aria-describedby', /entity-columns-note/);
    await expect(treeErrors(window)).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('Entity: one node says it in the singular, and the note follows a node that is deleted', async ({ app, window }) => {
    await loadQuery(app, window, ACCOUNT_QUERY);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await selectRow(window, 'account');
    await changeEntity(window.locator('#entity-name'), 'contact');
    await expect(note(window)).toContainText('3 nodes', { timeout: METADATA_WAIT });

    await deleteNode(window, nodeRow(window, 'order'));
    await selectRow(window, 'contact');
    await expect(note(window)).toHaveText('2 nodes use columns that contact does not have. They are marked as errors in the tree.');

    await deleteNode(window, nodeRow(window, 'condition'));
    await selectRow(window, 'contact');
    await expect(note(window)).toHaveText('1 node uses a column that contact does not have. It is marked as an error in the tree.');
  });

  test('Link entity: the note stands above the card, the field points to both, and changing the entity back clears it', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/>'
      + '<link-entity name="contact" from="parentcustomerid" to="accountid"><attribute name="fullname"/></link-entity></entity></fetch>');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await nodeRow(window, 'link entity').click();
    const entity = window.locator('#link-entity-name');
    await expect(entity).toHaveValue('contact');
    await expect(note(window)).toHaveCount(0);

    // fullname is a column of contact, not of account
    await changeEntity(entity, 'account');

    await expect(note(window)).toHaveText('1 node uses a column that account does not have. It is marked as an error in the tree.',
      { timeout: METADATA_WAIT });
    await expect(window.locator('#link-join-status')).toBeVisible();
    await expect(entity).toHaveAttribute('aria-describedby', 'entity-columns-note link-join-status');
    await expect(entity).not.toHaveAttribute('aria-invalid', 'true');
    const noteBox = await note(window).boundingBox();
    const cardBox = await window.locator('#link-join-status').boundingBox();
    expect(noteBox.y).toBeLessThan(cardBox.y);
    await expect(execute(window)).toBeDisabled();

    await closeFromList(window);
    await changeEntity(entity, 'contact');

    await expect(note(window)).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(entity).not.toHaveAttribute('aria-describedby', /entity-columns-note/);
  });
});
