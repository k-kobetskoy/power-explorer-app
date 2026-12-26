import { ElectronApplication, Locator, Page } from '@playwright/test';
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

/** A test table whose name no other table contains, so the list shows it alone. */
const TYPED_TABLE = 'pet_category';

test.describe('PER-248 the Parse key keeps what was typed in the form', () => {
  test('a name typed in Entity of the entity', async ({ app, window }) => {
    await open(app, window);
    await window.getByRole('treeitem').nth(1).click();
    const entity = field(window, 'entity-name');
    await expect(entity).toHaveValue('account');

    await entity.fill(TYPED_TABLE);
    await expect(entity).toBeFocused();
    await expect(window.locator('[data-entity-option]')).toHaveCount(1, { timeout: METADATA_WAIT });
    await expectXml(window, '<entity name="account">');
    await parseByKey(window);

    await expectXml(window, `<entity name="${TYPED_TABLE}">`);
    await expect(entity).toHaveValue(TYPED_TABLE);
  });

  test('a name typed in Entity of a link-entity', async ({ app, window }) => {
    await open(app, window);
    await nodeRow(window, 'link entity').click();
    const entity = field(window, 'link-entity-name');
    await expect(entity).toHaveValue('contact');

    // The form turns to Relationships when they arrive. An earlier click on "All entities" would not stop that
    const list = window.getByRole('group', { name: 'Entity list' });
    await expect(list.getByRole('button', { name: 'Relationships' })).toHaveAttribute('aria-pressed', 'true', { timeout: METADATA_WAIT });
    await list.getByRole('button', { name: 'All entities' }).click();
    await entity.fill(TYPED_TABLE);
    await expect(entity).toBeFocused();
    await expect(window.locator('[data-link-option]')).toHaveCount(1, { timeout: METADATA_WAIT });
    await expectXml(window, '<link-entity name="contact"');
    await parseByKey(window);

    await expectXml(window, `<link-entity name="${TYPED_TABLE}"`);
    await expect(entity).toHaveValue(TYPED_TABLE);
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

/** A table whose name other names contain: agenttask and others are in its list too. */
const SIMILAR_TABLE = 'task';
const LINK_OPTIONS = '[data-link-option^="entity:"]';

/** Types the name into All entities of the link and leaves the focus and the list as they are. */
async function typeInLink(app: ElectronApplication, window: Page): Promise<Locator> {
  await open(app, window);
  await nodeRow(window, 'link entity').click();
  const list = window.getByRole('group', { name: 'Entity list' });
  await expect(list.getByRole('button', { name: 'Relationships' })).toHaveAttribute('aria-pressed', 'true', { timeout: METADATA_WAIT });
  await list.getByRole('button', { name: 'All entities' }).click();
  const entity = field(window, 'link-entity-name');
  await entity.fill(SIMILAR_TABLE);
  return entity;
}

/** Rests the pointer on an option of the open list, which highlights it. */
async function restOn(option: Locator): Promise<void> {
  await option.hover();
  await expect(option).toHaveAttribute('data-highlighted', '');
}

/** The field and the query hold the name, also after the field is left. */
async function expectKept(window: Page, entity: Locator, tag: 'entity' | 'link-entity', name: string): Promise<void> {
  await expectXml(window, `<${tag} name="${name}"`);
  await expect(entity).toHaveValue(name);
  await treeRow(window, 'fullname').first().click();
  await expectXml(window, `<${tag} name="${name}"`);
}

test.describe('PER-266, PER-262 Enter takes the typed table, not a similar one in the list', () => {
  for (const key of ['Control+Shift+Enter', 'Control+Enter']) {
    test(`${key} right after typing in Entity of a link-entity`, async ({ app, window }) => {
      const entity = await typeInLink(app, window);
      await window.keyboard.press(key);

      await expectKept(window, entity, 'link-entity', SIMILAR_TABLE);
    });
  }

  test('Enter with the pointer resting on another table of a link-entity', async ({ app, window }) => {
    const entity = await typeInLink(app, window);
    await restOn(window.locator(LINK_OPTIONS).nth(1));
    await entity.press('Enter');

    await expectKept(window, entity, 'link-entity', SIMILAR_TABLE);
  });

  test('Enter with the pointer resting on another table of the entity', async ({ app, window }) => {
    await open(app, window);
    await window.getByRole('treeitem').nth(1).click();
    const entity = field(window, 'entity-name');
    await expect(entity).toHaveValue('account');
    await entity.fill(SIMILAR_TABLE);
    await restOn(window.locator('[data-entity-option]').nth(1));
    await entity.press('Enter');

    await expectKept(window, entity, 'entity', SIMILAR_TABLE);
  });

  test('Enter takes the table the arrows moved to', async ({ app, window }) => {
    const entity = await typeInLink(app, window);
    const options = window.locator(LINK_OPTIONS);
    await restOn(options.nth(0));
    await entity.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('data-highlighted', '');
    const chosen = (await options.nth(1).getAttribute('data-link-option'))!.replace('entity:', '');
    await entity.press('Enter');

    await expectKept(window, entity, 'link-entity', chosen);
  });

  test('Enter keeps a typed column with the pointer resting on a similar one', async ({ app, window }) => {
    await open(app, window);
    await treeRow(window, 'fullname').first().click();
    const column = field(window, 'attribute-name');
    // contact has firstname and yomifirstname
    await column.fill('firstname');
    await restOn(window.locator('hlm-autocomplete-item').nth(1));
    await column.press('Enter');

    await expect(column).toHaveValue('firstname');
    await expectXml(window, 'alias="c"><attribute name="firstname"');
  });
});

/** The options of a list come and go under the pointer; the browser sends their events a frame later. */
const POINTER_SETTLE = 300;

test.describe('PER-291 an option that comes under a resting pointer is not highlighted', () => {
  const options = (window: Page): Locator => window.locator('hlm-autocomplete-item');
  const highlighted = (window: Page): Locator => window.locator('hlm-autocomplete-item[data-highlighted]');

  async function openColumn(app: ElectronApplication, window: Page): Promise<Locator> {
    await open(app, window);
    await treeRow(window, 'fullname').first().click();
    return field(window, 'attribute-name');
  }

  test('the list opens under the pointer: Enter keeps the typed text', async ({ app, window }) => {
    const column = await openColumn(app, window);
    // Many columns of contact start so, and none is named so
    const partial = 'address1_';
    await column.fill(partial);
    await expect(options(window).nth(3)).toBeVisible({ timeout: METADATA_WAIT });
    const box = await options(window).nth(3).boundingBox();
    const pointer = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
    await column.press('Escape');
    await expect(options(window)).toHaveCount(0);
    await window.mouse.move(pointer.x, pointer.y);

    await column.fill('');
    await column.pressSequentially(partial);
    await expect.poll(() => window.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="option"]'), pointer)).toBe(true);
    await window.waitForTimeout(POINTER_SETTLE);
    await expect(highlighted(window)).toHaveCount(0);
    await column.press('Enter');

    await expect(column).toHaveValue(partial);
    await expectXml(window, `alias="c"><attribute name="${partial}"`);
  });

  test('the list scrolls under the pointer: the arrows keep the highlight', async ({ app, window }) => {
    const column = await openColumn(app, window);
    await column.fill('');
    await column.pressSequentially('a');
    await expect(options(window).nth(20)).toBeAttached({ timeout: METADATA_WAIT });
    const hovered = 2;
    await restOn(options(window).nth(hovered));

    // Enough steps for the list to scroll
    for (let step = 1; step <= 14; step++) {
      await column.press('ArrowDown');
      await window.waitForTimeout(POINTER_SETTLE);
      await expect(options(window).nth(hovered + step)).toHaveAttribute('data-highlighted', '');
    }
  });
});

test.describe('PER-328, PER-329 the highlight of a list follows what the user sees', () => {
  const options = (window: Page): Locator => window.locator('hlm-autocomplete-item');
  const highlighted = (window: Page): Locator => window.locator('hlm-autocomplete-item[data-highlighted]');

  async function typeColumn(app: ElectronApplication, window: Page): Promise<Locator> {
    await open(app, window);
    await treeRow(window, 'fullname').first().click();
    const column = field(window, 'attribute-name');
    await column.fill('');
    await column.pressSequentially('a');
    await expect(options(window).nth(20)).toBeAttached({ timeout: METADATA_WAIT });
    return column;
  }

  test('after a wheel scroll Enter takes the option under the pointer', async ({ app, window }) => {
    const column = await typeColumn(app, window);
    const resting = options(window).nth(2);
    await restOn(resting);
    const first = await resting.getAttribute('data-value');
    const box = await resting.boundingBox();
    const pointer = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const underPointer = () => window.evaluate(({ x, y }) =>
      document.elementFromPoint(x, y)?.closest('hlm-autocomplete-item')?.getAttribute('data-value'), pointer);

    await window.mouse.wheel(0, 600);
    await expect.poll(underPointer).not.toBe(first);
    await window.waitForTimeout(POINTER_SETTLE);
    const chosen = await underPointer();
    await expect(highlighted(window)).toHaveAttribute('data-value', chosen);
    await column.press('Enter');

    await expect(column).toHaveValue(chosen);
  });

  test('a list opened again while it is closing has no highlight from before', async ({ app, window }) => {
    const column = await typeColumn(app, window);
    await restOn(options(window).nth(2));
    // The pointer leaves the list, or it would highlight again as it moves
    await window.mouse.move(0, 0);

    await column.press('Escape');
    await column.dispatchEvent('click');

    await expect(options(window).nth(2)).toBeVisible();
    await window.waitForTimeout(POINTER_SETTLE);
    await expect(highlighted(window)).toHaveCount(0);
  });
});
