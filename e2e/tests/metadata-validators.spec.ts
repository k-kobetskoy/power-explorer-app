import { Page } from '@playwright/test';
import { dismissErrorDialog, errorIcon, errorText, loadQuery, nodeRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const reloadMetadata = (window: Page) => window.getByRole('button', { name: 'Reload metadata' }).click();

test.describe('PER-74 primary keys are valid attribute names', () => {
  test('accountid is accepted while an unknown column is still rejected', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="pe_no_such_attribute"/><attribute name="accountid"/></entity></fetch>');

    await expect(errorIcon(treeRow(window, 'pe_no_such_attribute'))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(errorIcon(treeRow(window, 'accountid'))).toHaveCount(0);
  });
});

test.describe('PER-135 names are compared exactly', () => {
  test('a name with other case or with spaces is an error, the exact name is not', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="NAME"/><attribute name=" name "/><attribute name="name"/></entity></fetch>');

    const rows = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
    await expect(rows).toHaveCount(3);
    // A row shows no error while its check is pending. The rows share one list of columns, so they are expected to answer in the same render
    await expect.poll(async () => [await errorIcon(rows.nth(0)).count(), await errorIcon(rows.nth(1)).count(), await errorIcon(rows.nth(2)).count()],
      { timeout: METADATA_WAIT }).toEqual([1, 1, 0]);
  });

  test('the case of a link-entity name can be corrected in the form', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/><link-entity name="Contact" from="parentcustomerid" to="accountid"/></entity></fetch>');

    const link = nodeRow(window, 'link entity');
    await expect(errorIcon(link)).toBeVisible({ timeout: METADATA_WAIT });

    await link.click();
    const entity = window.locator('#link-entity-name');
    await entity.fill('contact');
    await entity.press('Enter');

    await expect(entity).toHaveValue('contact');
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(errorIcon(link)).toHaveCount(0);
    await expect.poll(async () => withoutWhitespace(await editorText(window))).toContain('<link-entityname="contact"from="parentcustomerid"to="accountid"');
  });
});

test.describe('PER-95 the alias error says what to fix', () => {
  test('an alias that starts with a digit gets the rule in the message', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name" alias="1x"/></entity></fetch>');

    const attribute = treeRow(window, 'name');
    await expect(errorIcon(attribute)).toBeVisible();
    const message = await errorText(window, attribute);
    expect(message).toMatch(/^Alias must/);
    expect(message).not.toContain('Incorrect value');
  });

  // The rule is what Dataverse accepted on the sandbox (PER-209): it rejects these with 0x80041109
  const RULE = 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.';
  for (const alias of ['a-b', '\u00e4', '#x', 'a$']) {
    test(`PER-209 (PER-156) the alias '${alias}' is an error with the rule in the message`, async ({ app, window }) => {
      await loadQuery(app, window, `<fetch top="5"><entity name="account"><attribute name="name" alias="${alias}"/></entity></fetch>`);

      const attribute = treeRow(window, 'name');
      await expect(errorIcon(attribute)).toBeVisible();
      expect(await errorText(window, attribute)).toContain(RULE);
    });
  }

  test('PER-209 (PER-156) an alias with an underscore, a digit or a dot inside is accepted', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name" alias="_x1"/>' +
      '<attribute name="accountnumber" alias="a.b"/></entity></fetch>');

    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });
});

test.describe('PER-222 the alias of the entity is not checked', () => {
  // Dataverse ignores the alias of the main entity: it accepted all of these on the sandbox
  for (const alias of ['a-b', '1a']) {
    test(`<entity alias="${alias}"> has no error, Execute is on and the query shows rows`, async ({ app, window }) => {
      await loadQuery(app, window, `<fetch top="2"><entity name="systemuser" alias="${alias}"><attribute name="fullname"/></entity></fetch>`);

      const execute = window.getByRole('button', { name: 'Execute' });
      await expect(execute).toBeEnabled({ timeout: METADATA_WAIT });
      await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);

      await execute.click();
      await window.locator('button.view-tab', { hasText: 'Result' }).click();
      await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: METADATA_WAIT });
      await expect(window.locator('.error-message')).toHaveCount(0);
    });
  }

  test('the same alias on an attribute is still an error, the entity beside it is not', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="2"><entity name="systemuser" alias="a-b"><attribute name="fullname" alias="a-b"/></entity></fetch>');

    const attribute = treeRow(window, 'fullname');
    await expect(errorIcon(attribute)).toBeVisible();
    expect(await errorText(window, attribute)).toContain('Alias must start with a letter or underscore');
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(1);
  });
});

test.describe('PER-94 Esc in a field with suggestions', () => {
  test('Esc with the list closed keeps the attribute name', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    await nodeRow(window, 'attribute').click();

    const name = window.locator('#attribute-name');
    await expect(name).toHaveValue('name');
    await name.focus();
    await window.keyboard.press('Escape');
    await window.keyboard.press('Escape');

    await expect(name).toHaveValue('name');
    expect(withoutWhitespace(await editorText(window))).toContain('<attributename="name"');
  });
});

test.describe('PER-139 form and tree stay in step', () => {
  test('what is typed just before another node is selected reaches the node', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/><attribute name="accountid"/></entity></fetch>');
    const rows = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
    await rows.first().click();

    await window.locator('#attribute-alias').fill('typed_last');
    await rows.nth(1).click();

    await expect.poll(async () => withoutWhitespace(await editorText(window))).toContain('alias="typed_last"');
  });

  test('deleting a node never selects a node inside a collapsed link-entity', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/>' +
      '<link-entity name="contact" from="parentcustomerid" to="accountid"><attribute name="fullname"/></link-entity>' +
      '<filter><condition attribute="name" operator="eq" value="x"/></filter></entity></fetch>');

    await nodeRow(window, 'link entity').locator('.expand-icon').click();
    await expect(treeRow(window, 'fullname')).toHaveCount(0);

    const filter = nodeRow(window, 'filter');
    await filter.click();
    await filter.getByRole('button', { name: 'Delete node' }).click();

    await expect(window.locator('.tree-row.selected')).toHaveCount(1);
  });
});

test.describe('metadata that cannot be loaded, then reloaded (PER-134, PER-100)', () => {
  test('an unknown entity is marked as not found', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="pe_no_such_entity"><attribute name="name"/></entity></fetch>');

    const entity = treeRow(window, 'pe_no_such_entity');
    await expect(errorIcon(entity)).toBeVisible({ timeout: METADATA_WAIT });
    expect(await errorText(window, entity)).toMatch(/not found/i);

    await entity.click();
    await window.locator('#entity-name').fill('account');
    await expect(errorIcon(treeRow(window, 'account'))).toHaveCount(0, { timeout: METADATA_WAIT });
  });

  test('the checks are made again for the environment that is picked again, and the unknown entity stays marked', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/><link-entity name="pe_no_such_entity" from="a" to="b"/></entity></fetch>');
    const unknown = nodeRow(window, 'link entity');
    await expect(errorIcon(unknown)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(errorIcon(nodeRow(window, 'attribute'))).toHaveCount(0);

    await window.locator('app-connections a.envName').click();
    await window.getByRole('dialog').getByRole('region', { name: 'Recent environments' }).getByRole('button').first().click();
    await window.getByRole('dialog').getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => undefined);

    await expect(window.getByRole('dialog')).toHaveCount(0);
    await expect(errorIcon(unknown)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(errorIcon(nodeRow(window, 'attribute'))).toHaveCount(0);
  });

  test('PER-134: the entity name is checked again after the list failed to load once', async ({ app, window }) => {
    const entityList = /\/EntityDefinitions\?\$select=LogicalName,DisplayName,EntitySetName/;
    await window.route(entityList, route => route.abort('failed'));
    await dismissErrorDialog(window);
    await reloadMetadata(window);
    await dismissErrorDialog(window);

    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    const entity = treeRow(window, 'account').first();
    await expect(errorIcon(entity)).toBeVisible({ timeout: METADATA_WAIT });
    await dismissErrorDialog(window);
    expect(await errorText(window, entity)).toMatch(/Could not check/i);

    await window.unroute(entityList);
    await reloadMetadata(window);

    await expect(errorIcon(entity)).toHaveCount(0, { timeout: METADATA_WAIT });
  });

  test('PER-100: an attribute is checked again after the column list failed to load once', async ({ app, window }) => {
    const columnList = /\/EntityDefinitions\(LogicalName='account'\)\/Attributes\?/;
    await window.route(columnList, route => route.abort('failed'));
    await reloadMetadata(window);
    await dismissErrorDialog(window);

    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    const attribute = nodeRow(window, 'attribute');
    await expect(errorIcon(attribute)).toBeVisible({ timeout: METADATA_WAIT });
    await dismissErrorDialog(window);
    expect(await errorText(window, attribute)).toMatch(/Could not check/i);

    await window.unroute(columnList);
    await reloadMetadata(window);

    await expect(errorIcon(attribute)).toHaveCount(0, { timeout: METADATA_WAIT });
  });
});
