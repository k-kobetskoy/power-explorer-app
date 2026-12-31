import { Page } from '@playwright/test';
import { field, loadQuery, nodeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const DATE_COLUMNS_REQUEST = /\/Attributes\/Microsoft\.Dynamics\.CRM\.DateTimeAttributeMetadata\?\$select=LogicalName,Format,DateTimeBehavior/;
const TIME_OPERATORS = ['Last X Hours', 'Next X Hours', 'Older Than X Hours', 'Older Than X Minutes'];

interface DateColumn { LogicalName: string; Format: string; DateTimeBehavior: { Value: string } }

const query = (attribute: string, operator: string, value = '') =>
  `<fetch top="2"><entity name="contact"><attribute name="${attribute}"/><filter><condition attribute="${attribute}" operator="${operator}"${value ? ` value="${value}"` : ''}/></filter></entity></fetch>`;

/** Opens the condition and waits for the answer to the request for the date columns of its table. */
async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, xml: string): Promise<DateColumn[]> {
  await loadQuery(app, window, xml);
  const answer = window.waitForResponse(response => DATE_COLUMNS_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
  await nodeRow(window, 'condition').click();
  const response = await answer;
  expect(response.ok()).toBe(true);
  return (await response.json()).value;
}

const behaviorOf = (columns: DateColumn[], name: string): string[] => {
  const column = columns.find(candidate => candidate.LogicalName === name);
  return [column?.Format, column?.DateTimeBehavior?.Value];
};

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

async function runs(window: Page): Promise<boolean> {
  const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
  await window.getByRole('button', { name: 'Execute' }).click();
  return (await answer).ok();
}

test.describe('PER-175 date columns that hold only a day', () => {
  test('birthdate (DateOnly) has no operator of hours or minutes, a value of a day, and the query runs', async ({ app, window }) => {
    const columns = await openCondition(app, window, query('birthdate', 'eq', '1990-01-01'));
    expect(behaviorOf(columns, 'birthdate')).toEqual(['DateOnly', 'DateOnly']);

    await expectOffered(window, ['Equal', 'Greater Than', 'On', 'Last X Days', 'Older Than X Days'], TIME_OPERATORS);
    await expect(field(window, 'scalar-value')).toHaveAttribute('type', 'date');
    await expect(field(window, 'scalar-value')).toHaveValue('1990-01-01');
    expect(await runs(window)).toBe(true);
  });

  test('createdon (date and time) keeps the operators of hours and minutes, and a value with a time', async ({ app, window }) => {
    const columns = await openCondition(app, window, query('createdon', 'eq', '2024-01-01T10:30:00'));
    expect(behaviorOf(columns, 'createdon')).toEqual(['DateAndTime', 'UserLocal']);

    await expectOffered(window, ['Equal', ...TIME_OPERATORS], []);
    await expect(field(window, 'scalar-value')).toHaveAttribute('type', 'datetime-local');
    await expect(field(window, 'scalar-value')).toHaveValue('2024-01-01T10:30');
  });

  test('lastusedincampaign (format DateOnly, behavior UserLocal) is a column with a time: Dataverse runs the operators of hours', async ({ app, window }) => {
    const columns = await openCondition(app, window, query('lastusedincampaign', 'last-x-hours', '5'));
    expect(behaviorOf(columns, 'lastusedincampaign')).toEqual(['DateOnly', 'UserLocal']);

    await expectOffered(window, ['Equal', ...TIME_OPERATORS], []);
    await expect(window.locator('#scalar-operator')).toContainText('Last X Hours');
    expect(await runs(window)).toBe(true);
  });

  test('last-x-hours from the XML on birthdate stays in the select with its value, and is not run', async ({ app, window }) => {
    await openCondition(app, window, query('birthdate', 'last-x-hours', '5'));

    await expectOffered(window, ['Equal'], TIME_OPERATORS);
    await expect(window.locator('#scalar-operator')).toContainText('last-x-hours');
    await expect(field(window, 'scalar-value')).toHaveValue('5');
  });

  test('a time in the value of Equal on birthdate stays in the query, the field shows the day', async ({ app, window }) => {
    await openCondition(app, window, query('birthdate', 'eq', '1990-01-01T10:30:00'));

    await expect(field(window, 'scalar-value')).toHaveAttribute('type', 'date');
    await expect(field(window, 'scalar-value')).toHaveValue('1990-01-01');
    await expect(window.locator('.cm-content')).toContainText('1990-01-01T10:30:00');
  });
});
