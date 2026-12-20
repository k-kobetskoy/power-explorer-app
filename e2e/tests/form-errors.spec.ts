import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, selectRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST, logRequests } from '../support/requests';

const METADATA_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const hint = (window: Page): Locator => window.locator('[data-testid="execute-hint"]');
const attributeQuery = (attribute: string) =>
  `<fetch top="5"><entity name="account"><attribute name="${attribute}"/></entity></fetch>`;

test.describe('PER-144 errors at the fields and the reason Execute is off', () => {
  test('a new attribute is not red, the error shows after the empty field is left', async ({ app, window }) => {
    await loadQuery(app, window, attributeQuery('name'));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    const attributeRow = nodeRow(window, 'attribute');
    await attributeRow.hover();
    await attributeRow.getByRole('button', { name: 'Add another attribute' }).click();

    const attribute = window.locator('#attribute-name');
    await expect(attribute).toBeVisible();
    await expect(attribute).not.toHaveAttribute('aria-invalid', 'true');
    await expect(window.locator('#error-name')).toHaveCount(0);

    await attribute.focus();
    await window.locator('#attribute-alias').focus();

    await expect(window.locator('#error-name')).toContainText('required');
    await expect(attribute).toHaveAttribute('aria-invalid', 'true');
  });

  test('a query from XML with a wrong column shows the error at the field at once', async ({ app, window }) => {
    await loadQuery(app, window, attributeQuery('nme'));
    await expect(nodeRow(window, 'attribute').locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });

    await selectRow(window, 'nme');

    await expect(window.locator('#error-name')).toBeVisible();
    await expect(window.locator('#attribute-name')).toHaveAttribute('aria-invalid', 'true');
  });

  test('a disabled Execute lists the errors on hover, on Tab and on click, and sends no request', async ({ app, window }) => {
    const requests = logRequests(window);
    await loadQuery(app, window, attributeQuery('nme'));
    await expect(execute(window)).toBeDisabled({ timeout: METADATA_WAIT });
    await expect(execute(window)).toHaveAttribute('aria-disabled', 'true');
    const mark = requests.mark();

    await execute(window).hover();
    await expect(hint(window)).toContainText('Fix 1 error to run the query');
    await expect(hint(window)).toContainText('nme');

    await window.mouse.move(5, 5);
    await expect(hint(window)).toHaveCount(0);

    // Keyboard focus: the last input was a key, so the focus ring and the hint follow it
    await window.keyboard.press('Shift');
    await execute(window).focus();
    await expect(hint(window)).toContainText('Fix 1 error to run the query');

    await execute(window).blur();
    await expect(hint(window)).toHaveCount(0);

    await execute(window).click({ force: true });
    await expect(hint(window)).toContainText('Fix 1 error to run the query');

    expect(requests.since(mark).filter(address => QUERY_REQUEST.test(address))).toEqual([]);
  });

  test.describe('the name in the Entity field and Execute', () => {
    const systemUser = '<fetch top="3"><entity name="systemuser"/></fetch>';

    async function typeEntity(window: Page, name: string): Promise<void> {
      await selectRow(window, 'systemuser');
      const field = window.locator('#entity-name');
      await field.fill(name);
      // The list is open under the field; Escape would clear it, so the click goes straight to the button
    }

    test('a valid name that is typed and not yet applied runs with the new name on the first click', async ({ app, window }) => {
      const requests = logRequests(window);
      await loadQuery(app, window, systemUser);
      await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
      await typeEntity(window, 'team');
      const mark = requests.mark();

      await execute(window).click({ force: true });

      await expect.poll(() => requests.since(mark).filter(address => QUERY_REQUEST.test(address)), { timeout: METADATA_WAIT })
        .toEqual([expect.stringContaining('/teams?fetchXml=')]);
    });

    test('a name that matches no entity says so in the list, and the list is on the screen', async ({ app, window }) => {
      await loadQuery(app, window, systemUser);
      await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
      await typeEntity(window, 'pe_no_such_entity');

      await expect(window.locator('[data-testid="entity-empty"]')).toBeVisible();
      await expect(window.locator('[data-testid="entity-empty"]')).toContainText('No entity matches "pe_no_such_entity".');
    });

    test('an invalid name runs nothing and opens the reason', async ({ app, window }) => {
      const requests = logRequests(window);
      await loadQuery(app, window, systemUser);
      await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
      await typeEntity(window, 'pe_no_such_entity');
      const mark = requests.mark();

      await execute(window).click({ force: true });

      await expect(hint(window)).toBeVisible();
      await expect(execute(window)).toHaveAttribute('aria-disabled', 'true', { timeout: METADATA_WAIT });
      // The old name never runs and nothing waits behind the click
      await window.waitForTimeout(1_500);
      expect(requests.since(mark).filter(address => QUERY_REQUEST.test(address))).toEqual([]);
    });
  });
});
