import { Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const HIERARCHY_REQUEST = /\/OneToManyRelationships\?\$select=ReferencedAttribute&\$filter=IsHierarchical/;
const HIERARCHY_OPERATORS = ['Under', 'Under Or Equal', 'Not Under', 'Above', 'Above Or Equal'];
const GUID = '11111111-2222-3333-4444-555555555555';

const query = (entity: string, attribute: string, operator = 'eq', value = '') =>
  `<fetch top="2"><entity name="${entity}"><attribute name="${attribute}"/><filter><condition attribute="${attribute}" operator="${operator}"${value ? ` value="${value}"` : ''}/></filter></entity></fetch>`;

/** Opens the condition and waits for the answer to the request for the hierarchical keys of its table, when the column is a key. */
async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, xml: string, asksForHierarchy: boolean) {
  await loadQuery(app, window, xml);
  const answer = asksForHierarchy ? window.waitForResponse(response => HIERARCHY_REQUEST.test(response.url()), { timeout: METADATA_WAIT }) : undefined;
  await nodeRow(window, 'condition').click();
  const response = await answer;
  if (response) {
    expect(response.ok()).toBe(true);
    return (await response.json()).value as { ReferencedAttribute: string }[];
  }
  return undefined;
}

async function operatorsOffered(window: Page): Promise<string[]> {
  await window.locator('#scalar-operator').click({ timeout: METADATA_WAIT });
  const offered = await window.getByRole('option').allInnerTexts();
  await window.keyboard.press('Escape');
  return offered;
}

async function expectOffered(window: Page, present: string[], absent: string[]): Promise<void> {
  await expect(async () => {
    const offered = await operatorsOffered(window);
    for (const label of present) expect(offered).toContain(label);
    for (const label of absent) expect(offered).not.toContain(label);
  }).toPass({ timeout: METADATA_WAIT });
}

test.describe('PER-176 hierarchy operators only on the key of a table with a hierarchy', () => {
  test('the key of account offers them, and a query with under runs', async ({ app, window }) => {
    const relationships = await openCondition(app, window, query('account', 'accountid'), true);
    expect(relationships.map(relationship => relationship.ReferencedAttribute)).toEqual(['accountid']);
    await expectOffered(window, HIERARCHY_OPERATORS, []);

    await chooseOption(window, 'scalar-operator', 'Under');
    await field(window, 'scalar-value').fill(GUID);
    const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
    await window.getByRole('button', { name: 'Execute' }).click();
    expect((await answer).ok()).toBe(true);
  });

  test('a lookup of the same table offers none, and asks for no hierarchy', async ({ app, window }) => {
    const requests: string[] = [];
    window.on('request', request => requests.push(request.url()));
    await openCondition(app, window, query('account', 'parentaccountid'), false);

    await expectOffered(window, ['Equal', 'In'], HIERARCHY_OPERATORS);
    expect(requests.filter(address => HIERARCHY_REQUEST.test(address))).toEqual([]);
  });

  test('the key of a table without a hierarchy offers none', async ({ app, window }) => {
    const relationships = await openCondition(app, window, query('contact', 'contactid'), true);
    expect(relationships).toEqual([]);

    await expectOffered(window, ['Equal', 'In'], HIERARCHY_OPERATORS);
  });

  test('under from the XML on a lookup stays in the select with its value, and is not run', async ({ app, window }) => {
    await openCondition(app, window, query('account', 'parentaccountid', 'under', GUID), false);

    await expectOffered(window, ['Equal'], HIERARCHY_OPERATORS);
    await expect(window.locator('#scalar-operator')).toContainText('under');
    await expect(field(window, 'scalar-value')).toHaveValue(GUID);
  });
});
