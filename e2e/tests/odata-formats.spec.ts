import { ElectronApplication, Page } from '@playwright/test';
import { clipboardText, keepingClipboard } from '../support/clipboard';
import { parse } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST, jsonResponse } from '../support/requests';
import { expectEnvironment, reloadMetadata } from '../support/tabs';

/** The first metadata of a table takes a while */
const METADATA_WAIT = 90_000;

const panel = (window: Page) => window.getByRole('region', { name: 'Code' });
const editor = (window: Page) => window.locator('[data-pane="editor"] .cm-content');
const section = (window: Page, title: string) => panel(window).getByRole('region', { name: title, exact: true });
const copyButton = (window: Page, title: string) => panel(window).getByRole('button', { name: `Copy ${title}` });

// `loadQuery` of the helpers looks for one editor, and the panel has its own
async function loadQuery(window: Page, xml: string): Promise<void> {
  await editor(window).click();
  await window.keyboard.press('ControlOrMeta+A');
  // Not a paste: whoever uses the machine can change the clipboard during a long run
  await window.keyboard.insertText(xml);
  await parse(window);
}

async function openFormat(window: Page, label: string): Promise<void> {
  if (!await panel(window).count()) {
    await window.getByTestId('code-toggle').click();
  }
  await panel(window).getByRole('combobox', { name: 'Code format' }).click();
  await window.getByRole('option', { name: label, exact: true }).click();
}

const dateZone = (window: Page) => panel(window).getByRole('combobox', { name: 'Time zone of dates' });

async function chooseDateZone(window: Page, label: string): Promise<void> {
  await dateZone(window).click();
  await window.getByRole('option', { name: label, exact: true }).click();
}

async function copied(app: ElectronApplication, window: Page, title: string): Promise<string> {
  let text = '';
  await keepingClipboard(app, async () => {
    await copyButton(window, title).click();
    await expect.poll(() => clipboardText(app)).not.toBe('');
    text = await clipboardText(app);
  });
  return text;
}

/** Both addresses of a query that was just loaded: the FetchXML one tells that the panel has followed. */
async function addressesOf(app: ElectronApplication, window: Page, previous: string): Promise<{ fetchXml: string; odata: string }> {
  let fetchXml = '';
  await expect.poll(async () => fetchXml = await copied(app, window, 'FetchXML URL')).not.toBe(previous);
  await expect(copyButton(window, 'OData URL'), await section(window, 'OData URL').innerText())
    .toBeEnabled({ timeout: METADATA_WAIT });
  return { fetchXml, odata: await copied(app, window, 'OData URL') };
}

type Row = Record<string, unknown>;

/** A GET of the Web API with the token of the app, taken from a query that the app sends itself. */
async function signedGet(app: ElectronApplication, window: Page): Promise<(url: string) => Promise<{ value: Row[] } & Row>> {
  await loadQuery(window, '<fetch top="1"><entity name="pet_project"><attribute name="pet_name"/></entity></fetch>');
  const request = window.waitForRequest(QUERY_REQUEST);
  await window.getByRole('button', { name: 'Execute' }).click();
  const sent = await request;
  const origin = new URL(sent.url()).origin;
  const authorization = (await sent.allHeaders())['authorization'];
  // Execute shows the Result view, and the Code panel stands next to the XML
  await window.locator('button.view-tab', { hasText: 'Xml' }).click();

  return async url => {
    const { status, body } = await window.evaluate(async args => {
      const response = await fetch(args.url, { headers: { Authorization: args.authorization, Accept: 'application/json' } });
      return { status: response.status, body: await response.json() };
    }, { url: new URL(url, `${origin}/api/data/v9.2/`).href, authorization });
    // Without the address: it names the environment
    expect(status, JSON.stringify(body.error?.message)).toBe(200);
    return body;
  };
}

interface Case {
  readonly name: string;
  readonly xml: string;
  /** The key of the linked rows. FetchXML names it `c.<key>`. */
  readonly child?: string;
  /** The rows come in the same order. */
  readonly ordered?: true;
}

const project = (body: string, fetch = ''): string =>
  `<fetch${fetch}><entity name="pet_project"><attribute name="pet_name"/>${body}</entity></fetch>`;
const where = (conditions: string, type = 'and'): string => `<filter type="${type}">${conditions}</filter>`;
const is = (attribute: string, operator: string, value?: string): string =>
  `<condition attribute="${attribute}" operator="${operator}"${value === undefined ? '' : ` value="${value}"`}/>`;
const many = (attribute: string, operator: string, ...values: string[]): string =>
  `<condition attribute="${attribute}" operator="${operator}">${values.map(value => `<value>${value}</value>`).join('')}</condition>`;
const link = (name: string, from: string, to: string, type: string, body = ''): string =>
  `<link-entity name="${name}" from="${from}" to="${to}" link-type="${type}" alias="c">${body}</link-entity>`;

const key = (name: string): string => `<attribute name="${name}"/>`;
const tasks = (type: string, body = '') => link('pet_task', 'pet_projectid', 'pet_projectid', type, body);
const category = (type: string, body = '') => link('pet_category', 'pet_categoryid', 'pet_categoryid', type, body);
const tags = (type: string, body = '') => `<link-entity name="pet_project_tag" from="pet_projectid" to="pet_projectid" `
  + `link-type="${type}" intersect="true">${link('pet_tag', 'pet_tagid', 'pet_tagid', type, body)}</link-entity>`;
const DONE = where(is('pet_isdone', 'eq', '1'));
const NAMED = where(is('pet_name', 'like', '%a%'));

/** `categoryId`, `userId` and `ending`, the last letter of a name, are taken from the environment. */
function casesOf(categoryId: string, userId: string, ending: string): Case[] {
  const filtered = (name: string, conditions: string): Case => ({ name, xml: project(where(conditions)) });
  return [
    filtered('eq of a number', is('pet_headcount', 'eq', '5')),
    filtered('ne of a number keeps empty values', is('pet_headcount', 'ne', '5')),
    filtered('gt and le', is('pet_headcount', 'gt', '2') + is('pet_headcount', 'le', '20')),
    filtered('ge and lt of money', is('pet_budget', 'ge', '1000') + is('pet_budget', 'lt', '100000.5')),
    filtered('a decimal and a double', is('pet_score', 'gt', '1.5') + is('pet_ratio', 'lt', '0.9')),
    filtered('a whole number of 64 bits', is('pet_bignumber', 'gt', '1')),
    filtered('a choice', is('pet_priority', 'ne', '727000000')),
    filtered('a yes or no', is('pet_isbillable', 'eq', '1')),
    filtered('the state', is('statecode', 'eq', '0')),
    filtered('null', is('pet_summary', 'null')),
    filtered('not null', is('pet_summary', 'not-null')),
    filtered('a text', is('pet_name', 'ne', 'nothing')),
    filtered('like anywhere', is('pet_name', 'like', '%a%')),
    filtered('not like', is('pet_summary', 'not-like', '%a%')),
    filtered('like with a wildcard inside', is('pet_name', 'like', '%a_%')),
    filtered('begins with', is('pet_code', 'begins-with', 'P')),
    filtered('does not begin with', is('pet_summary', 'not-begin-with', 'A')),
    filtered('ends with', is('pet_name', 'ends-with', ending)),
    filtered('does not end with', is('pet_summary', 'not-end-with', 'a')),
    filtered('in', many('pet_headcount', 'in', '1', '5', '12')),
    filtered('not in keeps empty values', many('pet_priority', 'not-in', '727000000', '727000001')),
    filtered('between', many('pet_headcount', 'between', '2', '20')),
    filtered('not between', many('pet_headcount', 'not-between', '2', '20')),
    filtered('contain values', many('pet_channels', 'contain-values', '727000000')),
    filtered('does not contain values', many('pet_channels', 'not-contain-values', '727000000')),
    filtered('a date without time', is('pet_duedate', 'ge', '2026-01-01')),
    filtered('a date without time zone', is('pet_fixedmoment', 'ge', '2026-01-01T00:00')),
    filtered('a date of the user with a zone', is('pet_startson', 'ge', '2026-01-01T00:00:00Z')),
    filtered('a date of the user without a zone', is('pet_startson', 'ge', '2026-01-01T00:00')),
    filtered('on or after', is('createdon', 'on-or-after', '2026-01-01')),
    filtered('this year', is('createdon', 'this-year')),
    filtered('last years', is('createdon', 'last-x-years', '3')),
    filtered('between two dates', many('createdon', 'between', '2026-01-01', '2027-12-31')),
    filtered('the current user', is('ownerid', 'eq-userid')),
    // No record of the sandbox has another manager: the rows of the second condition show that empty ones stay out
    { name: 'not the current user', xml: project(where(is('pet_managerid', 'ne-userid') + is('pet_isbillable', 'eq', '1'), 'or')) },
    filtered('the business unit of the user', is('owningbusinessunit', 'eq-businessid')),
    filtered('a lookup by id', is('pet_categoryid', 'eq', categoryId)),
    filtered('a lookup in', many('pet_categoryid', 'in', categoryId)),
    filtered('not a user', is('pet_managerid', 'ne', userId)),
    filtered('two columns', `<condition attribute="pet_name" operator="ne" valueof="pet_code"/>`),
    filtered('nested groups',
      is('statecode', 'eq', '0') + where(is('pet_headcount', 'gt', '10') + where(
        is('pet_isbillable', 'eq', '1') + is('pet_summary', 'null'), 'and'), 'or')),

    { name: 'all columns and no order', xml: '<fetch top="7"><entity name="pet_project"/></fetch>', ordered: true },
    { name: 'top with an order', xml: project('<order attribute="pet_name" descending="true"/>', ' top="7"'), ordered: true },
    { name: 'order by a number and a date', xml: project('<order attribute="pet_headcount"/><order attribute="createdon"/>'
      + '<order attribute="pet_name"/>'), ordered: true },
    { name: 'order by a choice number', xml: project('<order attribute="pet_priority"/><order attribute="pet_name"/>',
      ' top="9" useraworderby="true"'), ordered: true },
    { name: 'the total count', xml: project('', ' returntotalrecordcount="true"') },

    { name: 'an inner lookup', xml: project(category('inner', key('pet_categoryid'))), child: 'pet_categoryid' },
    { name: 'an inner lookup without columns', xml: project(category('inner')) },
    { name: 'a filter behind a lookup', xml: project(category('inner', where(is('pet_name', 'ne', 'nothing')))) },
    { name: 'a negation behind a lookup', xml: project(category('inner', where(is('pet_name', 'not-like', '%zzz%')))) },
    { name: 'an outer lookup with a filter', xml: project(category('outer', key('pet_categoryid') + NAMED)), child: 'pet_categoryid' },
    { name: 'a condition that names the link', xml: project(category('inner')
      + where(`<condition entityname="c" attribute="pet_name" operator="eq" value="nothing"/>${is('pet_headcount', 'gt', '5')}`, 'or')) },
    { name: 'no record behind a lookup', xml: project(where(category('not any'))) },
    { name: 'a lookup to accounts', child: 'accountid',
      xml: project(link('account', 'accountid', 'pet_customerid', 'outer', key('accountid'))) },
    { name: 'a lookup to contacts', child: 'contactid',
      xml: project(link('contact', 'contactid', 'pet_customerid', 'outer', key('contactid'))) },
    // The lookup leads to two tables: a row of the other one has a value in it too
    { name: 'an inner lookup to accounts', child: 'accountid',
      xml: project(link('account', 'accountid', 'pet_customerid', 'inner', key('accountid'))) },
    { name: 'a negation behind a lookup to contacts', child: 'contactid',
      xml: project(link('contact', 'contactid', 'pet_customerid', 'inner',
        key('contactid') + where(is('fullname', 'ne', 'nothing')))) },
    { name: 'any contact behind a lookup', xml: project(where(link('contact', 'contactid', 'pet_customerid', 'any'))) },
    { name: 'no account behind a lookup', xml: project(where(link('account', 'accountid', 'pet_customerid', 'not any'))) },

    { name: 'an inner list', xml: project(tasks('inner', key('pet_taskid'))), child: 'pet_taskid' },
    { name: 'an inner list with a filter', xml: project(tasks('inner', key('pet_taskid') + DONE)), child: 'pet_taskid' },
    { name: 'an outer list with a filter', xml: project(tasks('outer', key('pet_taskid') + DONE)), child: 'pet_taskid' },
    { name: 'a sorted list', child: 'pet_taskid',
      xml: project(`<order attribute="pet_name"/>${tasks('outer', `${key('pet_taskid')}<order attribute="pet_name"/>`)}`) },
    { name: 'any', xml: project(where(tasks('any', DONE))) },
    { name: 'not any', xml: project(where(tasks('not any', DONE))) },
    { name: 'all', xml: project(where(tasks('all', DONE))) },
    { name: 'not all', xml: project(where(tasks('not all', DONE))) },
    { name: 'exists', xml: project(tasks('exists', DONE)) },
    { name: 'in a subquery', xml: project(tasks('in', DONE)) },
    { name: 'any in a group with or', xml: project(where(is('pet_headcount', 'gt', '20') + tasks('any', DONE), 'or')) },
    { name: 'a function inside any', xml: project(where(tasks('any', where(is('createdon', 'this-year'))))) },
    { name: 'many to many', xml: project(tags('inner', key('pet_tagid'))), child: 'pet_tagid' },
    { name: 'many to many with a filter', xml: project(tags('inner', key('pet_tagid') + NAMED)), child: 'pet_tagid' },
    { name: 'outer many to many', xml: project(tags('outer', key('pet_tagid'))), child: 'pet_tagid' }
  ];
}

/** `<key of the row>|<key of a linked row>`, the second part empty without one. */
function fetchXmlKeys(rows: Row[], entityKey: string, child: string | undefined): string[] {
  return rows.map(row => `${row[entityKey]}|${child ? row[`c.${child}`] ?? '' : ''}`);
}

function odataKeys(rows: Row[], entityKey: string, child: string | undefined): string[] {
  return rows.flatMap(row => {
    const expanded = child ? Object.entries(row)
      .filter(([name, value]) => !name.includes('@') && value !== null && typeof value === 'object')
      .flatMap(([, value]) => value as Row | Row[]) : [];
    return (expanded.length ? expanded : [{} as Row]).map(linked => `${row[entityKey]}|${child ? linked[child] ?? '' : ''}`);
  });
}

test.describe('PER-351 Web API URL and Power Automate', () => {
  test.use({ disposableProfile: true });

  test('the OData URL returns the rows and keys of the FetchXML URL', async ({ app, window }) => {
    test.setTimeout(1_200_000);
    await expectEnvironment(window);
    const get = await signedGet(app, window);
    const userId = (await get('WhoAmI'))['UserId'] as string;
    const categorized = await get('pet_projects?$select=_pet_categoryid_value&$filter=_pet_categoryid_value ne null&$top=1');
    const categoryId = categorized.value[0]['_pet_categoryid_value'] as string;
    const named = await get('pet_projects?$select=pet_name&$filter=pet_name ne null&$top=1');
    const ending = (named.value[0]['pet_name'] as string).trim().slice(-1);
    await openFormat(window, 'Web API URL');

    let previous = '';
    for (const { name, xml, child, ordered } of casesOf(categoryId, userId, ending)) {
      await test.step(name, async () => {
        await loadQuery(window, xml);
        const address = await addressesOf(app, window, previous);
        previous = address.fetchXml;

        const [expected, actual] = [await get(address.fetchXml), await get(address.odata)];
        const rows = fetchXmlKeys(expected.value, 'pet_projectid', child);
        const odata = odataKeys(actual.value, 'pet_projectid', child);
        if (ordered) {
          expect.soft(odata, name).toEqual(rows);
        } else {
          expect.soft([...odata].sort(), name).toEqual([...rows].sort());
        }
        // A comparison of nothing with nothing proves nothing
        expect.soft(rows.length, `${name}: the sandbox has no rows for it`).toBeGreaterThan(0);
      });
    }
  });

  test('OData reasons stand next to a FetchXML URL that runs; each field of List rows is copied alone', async ({ app, window }) => {
    test.setTimeout(400_000);
    await expectEnvironment(window);
    const get = await signedGet(app, window);
    await openFormat(window, 'Web API URL');

    await loadQuery(window, project(where(is('pet_name', 'ne', 'R&amp;D')), ' distinct="true" top="4"'));
    await expect(section(window, 'OData URL')).toContainText('OData cannot express this query', { timeout: METADATA_WAIT });
    await expect(copyButton(window, 'OData URL')).toHaveCount(0);
    await expect(panel(window).getByTestId('copy-code')).toHaveCount(0);
    const fetchXml = await copied(app, window, 'FetchXML URL');
    expect((await get(fetchXml)).value.length).toBe(4);

    await openFormat(window, 'Power Automate');
    await expect(section(window, 'Fetch Xml Query')).toContainText('<entity name="pet_project">');
    await expect(section(window, 'Why not the separate fields')).toContainText('OData has no distinct.');
    // PER-419: without a link there is nothing to warn about
    await expect(section(window, 'Fetch Xml Query')).not.toContainText('List rows may ignore distinct.');

    await loadQuery(window, project(where(is('pet_name', 'ne', 'R&amp;D')), ' top="4"'));
    await expect(copyButton(window, 'Filter rows')).toBeEnabled({ timeout: METADATA_WAIT });
    expect(await copied(app, window, 'Table name')).toBe('pet_projects');
    expect(await copied(app, window, 'Select columns')).toBe('pet_name');
    expect(await copied(app, window, 'Filter rows')).toBe(`pet_name ne 'R%26D'`);
    expect(await copied(app, window, 'Row count')).toBe('4');
    await expect(panel(window)).toContainText('Leave empty: Expand Query.');

    // Five conditions with a pattern that OData cannot say: the section shows three of them
    await openFormat(window, 'Web API URL');
    const patterns = [1, 2, 3, 4, 5].map(at => is('pet_name', 'like', `a%${at}`)).join('');
    await loadQuery(window, project(where(patterns, 'or')));
    const reasons = section(window, 'OData URL').locator('button.code-view-node');
    await expect(section(window, 'OData URL')).toContainText('a%1');
    await expect(reasons).toHaveCount(3);
    await section(window, 'OData URL').getByRole('button', { name: 'Show 2 more' }).click();
    await expect(reasons).toHaveCount(5);
    await expect(reasons.nth(3)).toBeFocused();

    // PER-419: List rows takes an aggregate query whole. Written as the app writes it, so the copy can be compared
    const aggregate = [
      '<fetch aggregate="true">',
      '  <entity name="pet_project">',
      '    <attribute name="pet_stage" alias="stage" groupby="true" />',
      '    <attribute name="pet_headcount" alias="sum" aggregate="sum" />',
      '  </entity>',
      '</fetch>'
    ].join('\n');
    await openFormat(window, 'Power Automate');
    await loadQuery(window, aggregate);
    await expect(section(window, 'Why not the separate fields')).toContainText('The query is an aggregate.');
    await expect(section(window, 'Fetch Xml Query')).toContainText('A group without a value comes without that field.');
    expect(await copied(app, window, 'Table name')).toBe('pet_projects');
    const whole = (await copied(app, window, 'Fetch Xml Query')).replace(/\r\n/g, '\n');
    expect(whole).toBe(aggregate);
    expect((await get(`pet_projects?fetchXml=${encodeURIComponent(whole)}`)).value.length).toBeGreaterThan(0);
  });

  test('the choice of the time zone changes the dates of the address and is remembered', async ({ app, window }) => {
    test.setTimeout(400_000);
    await expectEnvironment(window);
    const get = await signedGet(app, window);
    await openFormat(window, 'Web API URL');
    await expect(dateZone(window)).toContainText('Dates: UTC');

    const dates = is('createdon', 'ge', '2026-01-01T00:00') + is('createdon', 'lt', '2027-07-01T00:00');
    await loadQuery(window, project(where(dates)));
    await expect(copyButton(window, 'OData URL')).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(section(window, 'OData URL')).toContainText('Dates without a time zone are written as UTC.');

    // The zone and its rules as the environment has them: the rows are those of FetchXML, whatever the zone is
    await chooseDateZone(window, 'User time zone');
    await expect(section(window, 'OData URL'))
      .toContainText('written for your Dataverse time zone', { timeout: METADATA_WAIT });
    const rows = await get(await copied(app, window, 'OData URL'));
    const expected = await get(await copied(app, window, 'FetchXML URL'));
    expect(fetchXmlKeys(rows.value, 'pet_projectid', undefined).sort())
      .toEqual(fetchXmlKeys(expected.value, 'pet_projectid', undefined).sort());
    expect(rows.value.length).toBeGreaterThan(0);

    // The user of the test profile is in UTC, where both choices write the same: answer with Pacific time, code 4
    await window.route(/\/usersettingscollection\?\$select=timezonecode/,
      route => route.fulfill(jsonResponse([{ timezonecode: 4 }])));
    await reloadMetadata(window);
    await expect(section(window, 'OData URL')).toContainText('2026-01-01T08:00:00Z', { timeout: METADATA_WAIT });
    const address = decodeURIComponent(await copied(app, window, 'OData URL'));
    expect(address).toContain('createdon ge 2026-01-01T08:00:00Z and createdon lt 2027-07-01T07:00:00Z');
    // Dataverse reads these moments as the times of the query
    for (const [utc, local] of [['2026-01-01T08:00:00Z', '2026-01-01T00:00:00Z'], ['2027-07-01T07:00:00Z', '2027-07-01T00:00:00Z']]) {
      expect((await get(`LocalTimeFromUtcTime(TimeZoneCode=4,UtcTime=${utc})`))['LocalTime']).toBe(local);
    }

    await openFormat(window, 'C# FetchExpression');
    await expect(dateZone(window)).toHaveCount(0);
    await window.getByTestId('code-toggle').click();
    await openFormat(window, 'Power Automate');
    await expect(dateZone(window)).toContainText('Dates: user');
    await expect(section(window, 'Filter rows')).toContainText('2026-01-01T08:00:00Z', { timeout: METADATA_WAIT });
    await chooseDateZone(window, 'UTC');
    await expect(section(window, 'Filter rows')).toContainText('2026-01-01T00:00:00Z');
  });

  test('in a low window the notices of Power Automate scroll away with the fields', async ({ app, window }) => {
    test.setTimeout(400_000);
    await expectEnvironment(window);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 520));
    await openFormat(window, 'Power Automate');

    // Four notices: a list, a date without a zone, an alias and the total count
    await loadQuery(window, '<fetch returntotalrecordcount="true"><entity name="pet_project">'
      + '<attribute name="pet_name" alias="title"/>' + where(is('createdon', 'ge', '2026-01-01T00:00'))
      + tasks('outer', key('pet_taskid')) + '</entity></fetch>');
    await expect(copyButton(window, 'Expand Query')).toBeEnabled({ timeout: METADATA_WAIT });

    const scroll = panel(window).locator('.code-view-sections');
    const notices = scroll.locator('.code-view-panel-notice');
    await expect(notices).toHaveCount(4);
    await expect(notices.first()).toBeInViewport();
    await scroll.evaluate(box => box.scrollTop = box.scrollHeight);
    await expect(section(window, 'Expand Query')).toBeInViewport();
    await expect(notices.first()).not.toBeInViewport();
  });

  test('an address of more than 32,000 characters is shown at once', async ({ app, window }) => {
    test.setTimeout(400_000);
    await expectEnvironment(window);
    await openFormat(window, 'Web API URL');
    const ids = Array.from({ length: 900 }, (_, at) => `00000000-0000-0000-0000-${String(at).padStart(12, '0')}`);

    await loadQuery(window, project(where(many('pet_projectid', 'in', ...ids))));
    await expect(section(window, 'FetchXML URL')).toContainText('characters, a GET request takes 32,768', { timeout: 15_000 });
    await openFormat(window, 'C# FetchExpression');
    await expect(panel(window)).toContainText('FetchExpression', { timeout: 15_000 });
  });
});
