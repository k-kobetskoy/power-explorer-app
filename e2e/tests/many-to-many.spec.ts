import { Page } from '@playwright/test';
import { loadQuery, nodeRow, pressHistory, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

const query = (link: string) => `<fetch top="5"><entity name="systemuser"><attribute name="fullname"/>${link}</entity></fetch>`;
const pair = (type = '') =>
  `<link-entity name="teammembership" from="systemuserid" to="systemuserid"${type} intersect="true">` +
  `<link-entity name="team" from="teamid" to="teamid"${type}/></link-entity>`;

const xmlOf = async (window: Page) => withoutWhitespace(await editorText(window));
const card = (window: Page) => window.locator('#link-join-status');

/** Opens the list of relationships of the selected link-entity and picks the N:N one to `team`. */
async function pickTeamRelationship(window: Page): Promise<void> {
  await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'Relationships' }).click();
  await window.locator('#link-entity-name').click();
  await window.locator('[data-link-option^="N:N:"]', { hasText: 'team' }).first().click({ timeout: METADATA_WAIT });
}

test.describe('PER-88 many-to-many relationships in the link-entity form', () => {
  test('picking the N:N relationship writes the pair, and Execute runs it', async ({ app, window }) => {
    await loadQuery(app, window, query('<link-entity name="team" link-type="outer"/>'));
    await nodeRow(window, 'link entity').click();

    await pickTeamRelationship(window);

    await expect.poll(() => xmlOf(window)).toContain(withoutWhitespace(pair(' link-type="outer"')));
    await expect(card(window)).toContainText('N:N via teammembership');
    await expect(card(window)).toContainText('filled both links');
    await expect(window.locator('#link-entity-name')).toHaveValue('team');
    // The link to team now hangs under teammembership: its From and To are checked against that table
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('a pair from pasted XML is recognised on both links, and survives the round trip', async ({ app, window }) => {
    await loadQuery(app, window, query(pair()));

    await expect.poll(() => xmlOf(window)).toContain(withoutWhitespace(pair()));
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    await treeRow(window, 'teammembership').first().click();
    await expect(card(window)).toContainText('intersect table of systemuser and team', { timeout: METADATA_WAIT });

    await treeRow(window, 'team').last().click();
    await expect(card(window)).toContainText('N:N via teammembership', { timeout: METADATA_WAIT });
  });

  test('clearing the entity of the intersect link takes the pair apart and removes the empty link', async ({ app, window }) => {
    await loadQuery(app, window, query(pair()));
    await treeRow(window, 'teammembership').first().click();
    await expect(card(window)).toContainText('intersect table of', { timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Clear entity' }).click();

    await expect.poll(() => xmlOf(window)).not.toContain('intersect');
    expect(await xmlOf(window)).not.toContain('name="team"');
    await expect(card(window)).toContainText('The empty link to team was removed');
  });
});

test.describe('PER-251 the link-entity form on the query store', () => {
  test('one Undo takes back the pick of the N:N relationship of a link with a column', async ({ app, window }) => {
    const column = '<attribute name="name"/>';
    await loadQuery(app, window, query(`<link-entity name="team" link-type="outer">${column}</link-entity>`));
    const before = await xmlOf(window);
    await nodeRow(window, 'link entity').click();
    await pickTeamRelationship(window);
    await expect.poll(() => xmlOf(window)).toContain('name="teammembership"');

    await pressHistory(window, 'undo');

    await expect.poll(() => xmlOf(window)).toBe(before);
  });
});
