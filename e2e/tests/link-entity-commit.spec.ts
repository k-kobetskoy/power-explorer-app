import { Locator } from '@playwright/test';
import { loadQuery, nodeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { relationshipsOf } from '../support/requests';

const METADATA_WAIT = 60_000;

/** The first Tab goes to the clear button, which is part of the field; the second one leaves it. */
async function leaveField(entity: Locator): Promise<void> {
  await entity.press('Tab');
  await entity.page().keyboard.press('Tab');
}

const QUERY = '<fetch top="5"><entity name="account"><attribute name="name"/>'
  + '<link-entity name="contact" from="parentcustomerid" to="accountid"/></entity></fetch>';

test.describe('PER-148 the text of the Entity field of a link-entity', () => {
  test('a search text that matches no entity changes nothing when the field is left', async ({ app, window }) => {
    await loadQuery(app, window, QUERY);
    await nodeRow(window, 'link entity').click();
    const entity = window.locator('#link-entity-name');
    await expect(entity).toHaveValue('contact');
    await expect(window.locator('#link-join-status')).toContainText('contact_customer_accounts', { timeout: METADATA_WAIT });
    const before = withoutWhitespace(await editorText(window));

    await entity.click();
    await entity.fill('primary');
    await leaveField(entity);

    await expect(entity).toHaveValue('contact');
    expect(withoutWhitespace(await editorText(window))).toBe(before);
    await expect(window.locator('#link-join-status')).toContainText('contact_customer_accounts');
  });

  test('a relationship that was left is offered again after the entity is cleared and entered again', async ({ app, window }) => {
    await loadQuery(app, window, QUERY);
    await nodeRow(window, 'link entity').click();
    await expect(window.locator('#link-join-status')).toContainText('contact_customer_accounts', { timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Clear entity' }).click();
    const entity = window.locator('#link-entity-name');
    await entity.fill('contact');
    await leaveField(entity);

    await expect(window.locator('#link-join-status')).toContainText('no longer match contact_customer_accounts');
    await window.getByRole('button', { name: 'Restore From and To of contact_customer_accounts' }).click();

    await expect.poll(async () => withoutWhitespace(await editorText(window)))
      .toContain('<link-entityname="contact"from="parentcustomerid"to="accountid"');
  });
});

test.describe('PER-270 All entities pressed before the relationships arrive', () => {
  const presses: [string, (button: Locator) => Promise<void>][] = [
    ['a click', button => button.click()],
    ['the keyboard', button => button.press('Enter')]
  ];

  for (const [how, press] of presses) {
    test(`stays on All entities after ${how} on the button that is already on`, async ({ app, window }) => {
      let release!: () => void;
      const held = new Promise<void>(resolve => release = resolve);
      await window.route(relationshipsOf('account'), async route => {
        await held;
        await route.continue();
      });
      await loadQuery(app, window, QUERY);
      await nodeRow(window, 'link entity').click();
      const all = window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'All entities' });
      await expect(all).toHaveAttribute('aria-pressed', 'true');

      await press(all);
      release();

      await expect(window.locator('#link-join-status')).toContainText('contact_customer_accounts', { timeout: METADATA_WAIT });
      await expect(all).toHaveAttribute('aria-pressed', 'true');
    });
  }
});
