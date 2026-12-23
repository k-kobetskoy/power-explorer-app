import { Locator, Page } from '@playwright/test';
import { dismissErrorDialog, errorIcon, errorText, loadQuery, nodeRow, openSettings } from '../support/builder';
import { toolbarName } from '../support/environments';
import { expect, test } from '../support/fixtures';
import { ENTITY_LIST, columnList } from '../support/requests';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

/** The relationships of a table, as the link-entity form asks for them. */
const relationshipsOf = (entity: string): RegExp =>
  new RegExp(`/EntityDefinitions\\(LogicalName='${entity}'\\)\\?\\$select=LogicalName&\\$expand=`);

const reloadMetadata = (window: Page): Promise<void> => window.getByRole('button', { name: 'Reload metadata' }).click();
const card = (window: Page): Locator => window.locator('#link-join-status');
const entityList = (window: Page): Locator => window.locator('[data-testid="link-entity-empty"]');
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });

const accountWithLink = (link: string) =>
  `<fetch top="3"><entity name="account"><attribute name="name"/>${link}</entity></fetch>`;
const contactLink = '<link-entity name="contact" from="parentcustomerid" to="accountid"/>';

/** The open list of Entity covers the card under the field, so it is closed before the next step. */
async function closeEntityList(window: Page): Promise<void> {
  const entity = window.locator('#link-entity-name');
  await entity.press('Escape');
  await expect(entity).toHaveAttribute('aria-expanded', 'false');
  await expect(entityList(window)).toBeHidden();
}

async function switchMode(window: Page, label: 'Relationships' | 'All entities'): Promise<void> {
  const button = window.getByRole('button', { name: label });
  await button.click();
  await expect(button).toHaveAttribute('data-state', 'on');
}

async function waitForStart(window: Page): Promise<void> {
  await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
}

/** Makes the list of tables fail, as an offline request would, and asks for it again. */
async function failEntityList(window: Page): Promise<void> {
  await window.route(ENTITY_LIST, route => route.abort('failed'));
  await waitForStart(window);
  await dismissErrorDialog(window);
  await reloadMetadata(window);
  await dismissErrorDialog(window);
}

test.describe('PER-153 the messages say the real reason', () => {
  test('a request of the relationships that fails is named on the card and in the list, and Reload metadata brings the relationship back', async ({ app, window }) => {
    let fail = true;
    await window.route(relationshipsOf('account'), route => fail ? route.abort('failed') : route.continue());
    await loadQuery(app, window, accountWithLink(contactLink));
    await nodeRow(window, 'link entity').click();

    const failed = 'Could not load the relationships of account. Use Reload metadata at the top of the panel to try again.';
    await expect(card(window)).toContainText(failed, { timeout: METADATA_WAIT });
    await dismissErrorDialog(window);
    await expect(card(window)).not.toContainText('No relationship between');

    await switchMode(window, 'Relationships');
    await window.locator('#link-entity-name').fill('zzz');
    await expect(entityList(window)).toBeVisible();
    await expect(entityList(window)).toHaveText(failed);

    fail = false;
    await window.locator('#link-entity-name').fill('contact');
    await reloadMetadata(window);
    await expect(card(window)).toContainText('contact_customer_accounts', { timeout: METADATA_WAIT });
    await expect(card(window)).not.toContainText('Could not load');
  });

  test('a list of tables that fails: an attribute, an order, a From and a To say their entity could not be checked, not that it is wrong', async ({ app, window }) => {
    await failEntityList(window);
    await loadQuery(app, window, `<fetch top="3"><entity name="account"><attribute name="name"/><order attribute="name"/>${contactLink}</entity></fetch>`);

    expect(await errorText(window, nodeRow(window, 'attribute'))).toContain('Parent entity could not be checked');
    await dismissErrorDialog(window);
    expect(await errorText(window, nodeRow(window, 'order'))).toContain('The entity of this column could not be checked');

    await nodeRow(window, 'link entity').click();
    await expect(window.locator('#error-from')).toHaveText('Link entity could not be checked', { timeout: METADATA_WAIT });
    await expect(window.locator('#error-to')).toHaveText('Parent entity could not be checked');
    await expect(window.locator('#error-from')).not.toContainText('not valid');
  });

  test('the same typo in From and in To gives the same text', async ({ app, window }) => {
    await loadQuery(app, window, accountWithLink('<link-entity name="account" from="accountidd" to="accountidd"/>'));
    await nodeRow(window, 'link entity').click();

    await expect(window.locator('#error-from')).toHaveText("'accountidd' is not a column of account.", { timeout: METADATA_WAIT });
    await expect(window.locator('#error-to')).toHaveText("'accountidd' is not a column of account.");
  });

  test('an Image column is a column of the table, but not one to join on: From and To say so and do not offer it', async ({ app, window }) => {
    await loadQuery(app, window, accountWithLink('<link-entity name="contact" from="entityimage" to="entityimage"/>'));
    await nodeRow(window, 'link entity').click();

    const text = "'entityimage' is a column of %, but this app does not support joins on its type.";
    await expect(window.locator('#error-from')).toHaveText(text.replace('%', 'contact'), { timeout: METADATA_WAIT });
    await expect(window.locator('#error-to')).toHaveText(text.replace('%', 'account'));
    await expect(execute(window)).toBeDisabled();

    await window.locator('#link-from-attribute').fill('entityima');
    await expect(window.locator('hlm-autocomplete-content')).toBeVisible();
    await expect(window.locator('hlm-autocomplete-item .logical-name', { hasText: /^entityimage$/ })).toHaveCount(0);
    await expect(window.locator('hlm-autocomplete-item .logical-name', { hasText: /^entityimage_url$/ })).toHaveCount(1);
  });

  test('the list of Entity stays on the screen with its reason, in Relationships and in All entities', async ({ app, window }) => {
    await loadQuery(app, window, accountWithLink('<link-entity/>'));
    await nodeRow(window, 'link entity').click();
    const entity = window.locator('#link-entity-name');
    await expect(card(window)).toContainText('Pick a relationship', { timeout: METADATA_WAIT });

    await entity.fill('zzzz');
    await expect(entityList(window)).toBeVisible();
    await expect(entityList(window)).toHaveText('No relationship matches "zzzz". Switch to All entities to pick any entity.');

    await closeEntityList(window);
    await switchMode(window, 'All entities');
    await entity.fill('zzzz');
    await expect(entityList(window)).toBeVisible();
    await expect(entityList(window)).toHaveText('No entity matches "zzzz".');
  });

  test('a list of tables that fails: the Relationships list says the parent could not be checked, All entities says the list did not load', async ({ app, window }) => {
    await failEntityList(window);
    await loadQuery(app, window, accountWithLink('<link-entity/>'));
    await nodeRow(window, 'link entity').click();
    const entity = window.locator('#link-entity-name');
    await switchMode(window, 'Relationships');

    await entity.fill('zzzz');
    await expect(entityList(window)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(entityList(window)).toContainText('The parent entity could not be checked, so there are no relationships to offer.');
    await expect(card(window)).toContainText('The parent entity could not be checked');

    await closeEntityList(window);
    await switchMode(window, 'All entities');
    await entity.fill('zzzz');
    await expect(entityList(window)).toHaveText('Could not load the entities. Use Reload metadata at the top of the panel to try again.');
  });

  test('the Intersect line and the Duplicate attributes setting say what they do', async ({ app, window }) => {
    await loadQuery(app, window, accountWithLink(contactLink));
    await nodeRow(window, 'link entity').click();
    await window.getByRole('button', { name: /^Advanced/ }).click();
    await expect(window.locator('#intersect-desc')).toHaveText('Marks the link as an intersect (N:N) table; does not change the query.');

    const dialog = await openSettings(window, 'Query builder');
    await expect(dialog.locator('#set-dup-desc')).toContainText('even if they are used under another alias');
    await expect(dialog.locator('#set-dup-desc')).toContainText('The same attribute under different aliases is not a duplicate.');
  });
});

test.describe('PER-153 the alias of the main entity', () => {
  test('<entity alias="a"> is accepted by Dataverse: the query runs and shows rows', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="2"><entity name="systemuser" alias="a"><attribute name="fullname"/></entity></fetch>');
    await expect(errorIcon(nodeRow(window, 'attribute'))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();

    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});
