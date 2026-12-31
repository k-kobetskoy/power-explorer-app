import { Route } from '@playwright/test';
import { errorIcon, errorText, loadQuery, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { ENTITY_LIST } from '../support/requests';
import { expectEnvironment, openSessionMenu } from '../support/tabs';

test.describe('PER-187 the error icon of the tree appears together with its text', () => {
  test('while the list of tables is on its way there is no icon, and one hover shows the text when the list has come', async ({ app, window }) => {
    const held: Route[] = [];
    let hold = false;
    await window.route(ENTITY_LIST, route => {
      if (hold) {
        held.push(route);
      } else {
        void route.continue();
      }
    });

    // The item is off without an environment and while the list of the start is loading
    await expectEnvironment(window);
    const menu = await openSessionMenu(window);
    const reload = menu.getByRole('menuitem', { name: 'Reload metadata' });
    await expect(reload).toBeEnabled({ timeout: 30_000 });
    hold = true;
    await reload.click();
    await expect.poll(() => held.length, { message: 'the list was not asked for again' }).toBeGreaterThan(0);
    await loadQuery(app, window, '<fetch top="5"><entity name="pe_no_such_entity"><attribute name="name"/></entity></fetch>');

    const entity = treeRow(window, 'pe_no_such_entity');
    await expect(entity).toBeVisible();
    await expect(errorIcon(entity)).toHaveCount(0);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Execute' })).toBeDisabled();

    hold = false;
    for (const route of held.splice(0)) {
      await route.continue().catch(() => undefined);
    }

    expect(await errorText(window, entity)).toMatch(/not found/i);
  });
});
