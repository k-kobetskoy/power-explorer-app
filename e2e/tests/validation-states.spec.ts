import { Route } from '@playwright/test';
import { dismissErrorDialog, errorIcon, errorText, field, loadQuery, nodeRow } from '../support/builder';
import { toolbarName } from '../support/environments';
import { expect, test } from '../support/fixtures';
import { columnList } from '../support/requests';

const METADATA_WAIT = 60_000;

test.describe('PER-245 what the checks show while a list is on its way or has failed', () => {
  test('an error that is already known is listed by Execute while the columns are still loading', async ({ app, window }) => {
    const held: Route[] = [];
    let hold = true;
    await window.route(columnList('account'), route => {
      if (hold) {
        held.push(route);
      } else {
        void route.continue();
      }
    });
    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });

    await loadQuery(app, window, '<fetch top="0"><entity name="account"><attribute name="name"/></entity></fetch>');
    await expect.poll(() => held.length, { message: 'the columns were not asked for', timeout: METADATA_WAIT }).toBeGreaterThan(0);

    const execute = window.getByRole('button', { name: 'Execute' });
    const hint = window.getByTestId('execute-hint');
    await expect(execute).toBeDisabled();
    await execute.hover();
    await expect(hint).toContainText('Fix 1 error to run the query');
    await expect(hint).toContainText('Must be a whole number from 1 to 5000');
    await expect(errorIcon(nodeRow(window, 'attribute'))).toHaveCount(0);

    hold = false;
    for (const route of held.splice(0)) {
      await route.continue().catch(() => undefined);
    }
    await expect(hint).toContainText('Fix 1 error to run the query');
  });

  test('after a list that failed, an edit of one field takes "Could not check" off every node', async ({ app, window }) => {
    let fail = true;
    await window.route(columnList('account'), route => fail ? route.abort('failed') : route.continue());
    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });

    await loadQuery(app, window, '<fetch top="3"><entity name="account"><attribute name="name"/>'
      + '<filter><condition attribute="name" operator="not-null"/></filter><order attribute="name"/></entity></fetch>');
    const rows = [nodeRow(window, 'attribute'), nodeRow(window, 'condition'), nodeRow(window, 'order')];
    for (const row of rows) {
      await expect(errorIcon(row)).toBeVisible({ timeout: METADATA_WAIT });
      await dismissErrorDialog(window);
      expect(await errorText(window, row)).toContain('Could not check');
    }

    fail = false;
    await rows[0].click();
    await dismissErrorDialog(window);
    for (const row of rows) {
      await expect(errorIcon(row)).toBeVisible();
    }

    const alias = field(window, 'attribute-alias');
    await alias.fill('account_name');
    await alias.press('Tab');

    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled();
  });
});
