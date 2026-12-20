import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const TARGETS_REQUEST = /\/Attributes\/Microsoft\.Dynamics\.CRM\.LookupAttributeMetadata\?/;

const USER_OPERATORS = ['Equal User ID', 'Not Equal User ID'];
const BUSINESS_UNIT_OPERATORS = ['Equal Business ID', 'Not Equal Business ID'];

const query = (entity: string, condition: string) =>
  `<fetch top="2"><entity name="${entity}"><attribute name="${entity === 'systemuser' ? 'fullname' : 'name'}"/><filter>${condition}</filter></entity></fetch>`;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });

/** Opens the condition and, for a lookup, waits for the answer to the request for its targets. */
async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, xml: string, lookup = true): Promise<void> {
  await loadQuery(app, window, xml);
  const targets = lookup ? window.waitForResponse(response => TARGETS_REQUEST.test(response.url()), { timeout: METADATA_WAIT }) : undefined;
  await nodeRow(window, 'condition').click();
  const answer = await targets;
  if (answer) {
    expect(answer.ok()).toBe(true);
  }
}

/** The operators the select offers. The list follows the answer to the targets request, so it is read until it settles. */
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

test.describe('PER-172 user and business unit operators only on suitable columns', () => {
  test('a lookup to systemuser offers the user operators and not the business unit ones, and the request for the targets is answered', async ({ app, window }) => {
    await loadQuery(app, window, query('account', '<condition attribute="createdby" operator="eq"/>'));
    const answer = window.waitForResponse(response => TARGETS_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
    await nodeRow(window, 'condition').click();

    const body = await (await answer).json();
    const createdBy = body.value.find((column: { LogicalName: string }) => column.LogicalName === 'createdby');
    expect(createdBy.Targets).toEqual(['systemuser']);
    await expectOffered(window, USER_OPERATORS, BUSINESS_UNIT_OPERATORS);
  });

  test('a lookup to businessunit offers the business unit operators and not the user ones', async ({ app, window }) => {
    await openCondition(app, window, query('account', '<condition attribute="owningbusinessunit" operator="eq"/>'));

    await expectOffered(window, BUSINESS_UNIT_OPERATORS, USER_OPERATORS);
  });

  test('a lookup to contact and the key of account offer neither', async ({ app, window }) => {
    await openCondition(app, window, query('account', '<condition attribute="primarycontactid" operator="eq"/>'));
    await expectOffered(window, [], ['Under', 'Above', ...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]);
  });

  test('the key of account offers neither', async ({ app, window }) => {
    await openCondition(app, window, query('account', '<condition attribute="accountid" operator="eq"/>'), false);
    await expectOffered(window, ['Under', 'Above'], [...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]);
  });

  test('the key systemuserid in systemuser offers the user operators', async ({ app, window }) => {
    await openCondition(app, window, query('systemuser', '<condition attribute="systemuserid" operator="eq"/>'), false);
    await expectOffered(window, USER_OPERATORS, BUSINESS_UNIT_OPERATORS);
  });

  test('eq-userid from the XML on a lookup to contact stays, Execute is on and the query runs', async ({ app, window }) => {
    await openCondition(app, window, query('account', '<condition attribute="primarycontactid" operator="eq-userid"/>'));
    await expectOffered(window, [], ['Under', 'Above', ...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]);

    await expect(window.locator('#scalar-operator')).toContainText('eq-userid');
    await expect(execute(window)).toBeEnabled();
    const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
    await execute(window).click();
    expect((await answer).ok()).toBe(true);
  });
});
