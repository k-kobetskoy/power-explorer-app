import { Metadata } from '../core/metadata';
import { treeOf } from './code-format-testing';
import { ODataQuery, convertToOData } from './odata';
import { ODATA_METADATA, fetchOf } from './odata-testing';
import { runningTree } from './running-query';

const convert = (xml: string, metadata: Metadata = ODATA_METADATA) => convertToOData(runningTree(treeOf(xml)), metadata);

function queryOf(body: string, attributes = ''): ODataQuery {
  const result = convert(fetchOf(body, attributes));
  if (result.kind !== 'query') {
    throw new Error(JSON.stringify(result));
  }
  return result.query;
}

function reasonsOf(body: string, attributes = ''): string {
  const result = convert(fetchOf(body, attributes));
  return result.kind === 'reasons' ? result.reasons.map(reason => reason.message).join(' | ') : `no reasons: ${result.kind}`;
}

const condition = (attribute: string, operator: string, value?: string): string =>
  `<condition attribute="${attribute}" operator="${operator}"${value === undefined ? '' : ` value="${value}"`}/>`;

const filterOf = (conditions: string, type = 'and'): string => `<filter type="${type}">${conditions}</filter>`;

const linkOf = (name: string, from: string, to: string, type = 'inner', body = ''): string =>
  `<link-entity name="${name}" from="${from}" to="${to}" link-type="${type}">${body}</link-entity>`;

const primaryContact = (type: string, body = '') => linkOf('contact', 'contactid', 'primarycontactid', type, body);
const contacts = (type: string, body = '') => linkOf('contact', 'parentaccountid', 'accountid', type, body);
const leads = (type: string, body = '') =>
  linkOf('accountleads', 'accountid', 'accountid', type, linkOf('lead', 'leadid', 'leadid', 'inner', body));

const NAMED = filterOf(condition('name', 'eq', 'a'));

describe('the OData request of a query (PER-351)', () => {
  it('needs no option for every column of a table', () => {
    expect(queryOf('<all-attributes/>')).toMatchObject({
      entitySet: 'accounts', select: null, filter: null, orderby: null, expand: null, top: null, totalCount: false
    });
    expect(queryOf('')).toMatchObject({ select: null });
  });

  it('selects the columns, lookups by their value property', () => {
    const query = queryOf('<attribute name="name"/><attribute name="primarycontactid" alias="boss"/>');

    expect(query.select).toBe('name,_primarycontactid_value');
    expect(query.aliases).toEqual([{ column: 'primarycontactid', alias: 'boss' }]);
  });

  it('orders by the primary key when only a part of the rows comes back', () => {
    expect(queryOf('<attribute name="name"/>', ' top="5"')).toMatchObject({ top: 5, orderby: 'accountid' });
    expect(queryOf('<order attribute="name" descending="true"/>', ' top="5"').orderby).toBe('name desc');
    expect(queryOf('', ' count="50"')).toMatchObject({ pageSize: 50, orderby: 'accountid' });
    expect(queryOf('', ' returntotalrecordcount="true"').totalCount).toBe(true);
  });

  it.each([
    ['eq', 'eq'], ['ne', 'ne'], ['gt', 'gt'], ['le', 'le']
  ])('compares with %s', (operator, word) => {
    expect(queryOf(filterOf(condition('revenue', operator, '10'))).filter).toBe(`revenue ${word} 10`);
  });

  it('writes groups of conditions, with brackets where the word changes', () => {
    const body = filterOf(condition('name', 'eq', `O'Brien`)
      + filterOf(condition('revenue', 'null') + condition('statecode', 'not-null'), 'or'));

    expect(queryOf(body).filter).toBe(`name eq 'O''Brien' and (revenue eq null or statecode ne null)`);
  });

  it('writes lists and ranges as comparisons', () => {
    const values = '<condition attribute="industrycode" operator="not-in"><value>1</value><value>2</value></condition>';
    const range = '<condition attribute="revenue" operator="between"><value>1</value><value>2</value></condition>';

    expect(queryOf(filterOf(values + range)).filter)
      .toBe('industrycode ne 1 and industrycode ne 2 and revenue ge 1 and revenue le 2');
  });

  it.each([
    ['like', '%ab%', `contains(name,'ab')`],
    ['not-like', 'ab%', `not startswith(name,'ab')`],
    ['ends-with', 'ab', `endswith(name,'ab')`],
    ['not-begin-with', 'ab', `not startswith(name,'ab')`]
  ])('writes %s', (operator, value, filter) => {
    expect(queryOf(filterOf(condition('name', operator, value))).filter).toBe(filter);
  });

  it('calls the function of Dataverse for the other operators', () => {
    expect(queryOf(filterOf(condition('createdon', 'last-x-days', '7') + condition('ownerid', 'eq-userid'))).filter)
      .toBe(`Microsoft.Dynamics.CRM.LastXDays(PropertyName='createdon',PropertyValue=7) `
        + `and Microsoft.Dynamics.CRM.EqualUserId(PropertyName='ownerid')`);
    expect(queryOf(filterOf('<condition attribute="interests" operator="contain-values"><value>1</value></condition>')).filter)
      .toBe(`Microsoft.Dynamics.CRM.ContainValues(PropertyName='interests',PropertyValues=['1'])`);
  });

  it('compares two columns of the main table', () => {
    const body = filterOf('<condition attribute="revenue" operator="gt" valueof="rate"/>');

    expect(queryOf(body).filter).toBe('revenue gt rate');
    expect(reasonsOf(filterOf('<condition attribute="numberofemployees" operator="eq" valueof="numberofemployees"/>')))
      .toContain('OData cannot compare');
  });

  it.each([
    ['', 'aggregate="true"', 'OData does not translate aggregates.'],
    ['', 'distinct="true"', 'OData has no distinct.'],
    ['', 'page="2" count="10"', 'OData has no page numbers'],
    ['', 'datasource="retained"', 'another data source'],
    ['<attribute name="owneridname"/>', '', `OData has no column 'owneridname'.`],
    [filterOf(condition('createdon', 'eq', '2026-03-15')), '', 'is a day without a time'],
    [filterOf(condition('name', 'like', 'a%b')), '', 'OData cannot say the pattern'],
    ['<order attribute="statecode"/>', '', 'FetchXML sorts \'statecode\' by its labels'],
    [linkOf('contact', 'emailaddress1', 'name'), '', 'No relationship of account']
  ])('gives a reason for %s %s', (body, attributes, reason) => {
    expect(reasonsOf(body, attributes ? ` ${attributes}` : '')).toContain(reason);
  });

  it('writes a time without a time zone as UTC, or for the time zone of the user', () => {
    const xml = fetchOf(filterOf(condition('createdon', 'ge', '2026-03-15T08:30')));

    expect(queryOf(filterOf(condition('createdon', 'ge', '2026-03-15T08:30'))))
      .toMatchObject({ filter: 'createdon ge 2026-03-15T08:30:00Z', localDates: true });
    // The zone of the test metadata is 5:30 ahead of UTC
    expect(convertToOData(runningTree(treeOf(xml)), ODATA_METADATA, { dateZone: 'user' }))
      .toMatchObject({ query: { filter: 'createdon ge 2026-03-15T03:00:00Z', localDates: true } });
  });

  it('keeps the time zone a value has, and asks for no zone', () => {
    const xml = fetchOf(filterOf(condition('createdon', 'ge', '2026-03-15T08:30:00+02:00')));
    const metadata: Metadata = { ...ODATA_METADATA, userTimeZone: () => ({ state: 'missing' }) };

    expect(convertToOData(runningTree(treeOf(xml)), metadata, { dateZone: 'user' }))
      .toMatchObject({ query: { filter: 'createdon ge 2026-03-15T08:30:00+02:00', localDates: false } });
  });

  it('waits for the time zone of the user', () => {
    const xml = fetchOf(filterOf(condition('createdon', 'ge', '2026-03-15T08:30')));
    const metadata: Metadata = { ...ODATA_METADATA, userTimeZone: () => ({ state: 'missing' }) };

    expect(convertToOData(runningTree(treeOf(xml)), metadata, { dateZone: 'user' }))
      .toMatchObject({ kind: 'needs', needs: [{ key: { kind: 'userTimeZone' } }] });
    expect(convert(xml, metadata)).toMatchObject({ kind: 'query' });
  });

  it('sorts choices by their numbers when FetchXML does', () => {
    expect(queryOf('<order attribute="statecode"/>', ' useraworderby="true"').orderby).toBe('statecode');
  });

  describe('a lookup', () => {
    it('keeps only rows with a record for an inner link, and expands its columns', () => {
      expect(queryOf(primaryContact('inner', '<attribute name="name"/>'))).toMatchObject({
        select: 'accountid',
        filter: '_primarycontactid_value ne null',
        expand: 'primarycontactid($select=name)'
      });
    });

    it('filters through the path to the record', () => {
      expect(queryOf(primaryContact('inner', NAMED)))
        .toMatchObject({ filter: `_primarycontactid_value ne null and primarycontactid/name eq 'a'`, expand: null });
    });

    it('leaves the row for a filter of an outer link', () => {
      expect(queryOf(primaryContact('outer', `<attribute name="name"/>${NAMED}`)))
        .toMatchObject({ filter: null, expand: `primarycontactid($select=name;$filter=name eq 'a')` });
    });

    it('takes a condition of the main filter that names the link', () => {
      const link = '<link-entity name="contact" from="contactid" to="primarycontactid" alias="c"/>';
      const body = filterOf('<condition entityname="c" attribute="name" operator="eq" value="a"/>');

      expect(queryOf(link + body).filter).toContain(`primarycontactid/name eq 'a'`);
    });

    it('asks for an empty lookup for a not any link without a filter', () => {
      expect(queryOf(filterOf(primaryContact('not any'))).filter).toBe('_primarycontactid_value eq null');
    });

    it.each([
      [primaryContact('inner', filterOf(condition('name', 'not-null'))), 'cannot ask for a value'],
      [primaryContact('inner', filterOf(condition('createdon', 'today'))), `cannot use 'today'`],
      [primaryContact('inner', filterOf(condition('ownerid', 'ne', 'b29aec26-80eb-f111-84e7-7ced8dc695db'))), 'cannot exclude'],
      [primaryContact('inner', linkOf('systemuser', 'systemuserid', 'ownerid', 'inner', NAMED)), 'two lookups'],
      [primaryContact('inner', '<order attribute="name"/>'), 'cannot sort by a column of a related table'],
      [filterOf(primaryContact('not any', NAMED)), `'not any' link over a lookup with a filter`],
      [filterOf(primaryContact('all', NAMED)), `'all' link over a lookup`]
    ])('gives a reason for what a path does not say: %s', (body, reason) => {
      expect(reasonsOf(body)).toContain(reason);
    });
  });

  it('asks a lookup of several tables for the record behind the path, not for its value', () => {
    const link = (type: string, body = '') => linkOf('contact', 'contactid', 'customerid', type, body);

    expect(queryOf(link('outer', '<attribute name="name"/>')))
      .toMatchObject({ filter: null, expand: 'customerid_contact($select=name)' });
    const record = 'customerid_contact/createdon gt 1753-01-01T00:00:00Z';
    expect(queryOf(link('inner')).filter).toBe(record);
    expect(queryOf(link('inner', filterOf(condition('name', 'ne', 'a')))).filter)
      .toBe(`${record} and customerid_contact/name ne 'a'`);
    expect(queryOf(filterOf(link('any'))).filter).toBe(record);
    expect(queryOf(filterOf(link('not any'))).filter).toBe(`not (${record})`);
  });

  it('gives a reason for a lookup of several tables whose target has no createdon', () => {
    const metadata: Metadata = {
      ...ODATA_METADATA,
      columns: () => ({ state: 'loaded', data: [{ logicalName: 'name', attributeType: 'String', displayName: '' }] })
    };
    const result = convert(fetchOf(linkOf('contact', 'contactid', 'customerid')), metadata);

    expect(result).toMatchObject({ kind: 'reasons', reasons: [{ message: expect.stringContaining('has no createdon column') }] });
  });

  describe('a list', () => {
    it('filters the rows by any and expands the filtered list', () => {
      expect(queryOf(contacts('inner', `<attribute name="name"/>${NAMED}`))).toMatchObject({
        filter: `contact_customer_accounts/any(o:o/name eq 'a')`,
        expand: `contact_customer_accounts($select=name;$filter=name eq 'a')`,
        lists: ['contact']
      });
    });

    it('expands an outer list without a condition on the rows', () => {
      expect(queryOf(contacts('outer', '<attribute name="name"/>')))
        .toMatchObject({ filter: null, expand: 'contact_customer_accounts($select=name)' });
    });

    it.each(['exists', 'in'])('only filters with %s', type => {
      expect(queryOf(contacts(type, NAMED)))
        .toMatchObject({ filter: `contact_customer_accounts/any(o:o/name eq 'a')`, expand: null, lists: [] });
    });

    it.each([
      ['any', `contact_customer_accounts/any(o:o/name eq 'a')`],
      ['not all', `contact_customer_accounts/any(o:o/name eq 'a')`],
      ['not any', `not contact_customer_accounts/any(o:o/name eq 'a')`],
      ['all', `contact_customer_accounts/any() and not contact_customer_accounts/any(o:o/name eq 'a')`]
    ])('only filters with %s', (type, filter) => {
      expect(queryOf(filterOf(contacts(type, NAMED)))).toMatchObject({ filter, expand: null, lists: [] });
    });

    it('names the list of a many to many relationship', () => {
      expect(queryOf(leads('inner', `<attribute name="name"/>${NAMED}`))).toMatchObject({
        filter: `accountleads_leads/any(o:o/name eq 'a')`,
        expand: `accountleads_leads($select=name;$filter=name eq 'a')`
      });
    });

    it('sorts a list inside its row when the query sorts its rows', () => {
      const sorted = contacts('outer', '<attribute name="name"/><order attribute="name"/>');

      expect(queryOf(`<order attribute="name"/>${sorted}`).expand)
        .toBe('contact_customer_accounts($select=name;$orderby=name)');
      expect(reasonsOf(sorted)).toContain('OData sorts a list only inside its row');
    });

    it.each([
      [contacts('inner', contacts('inner')), 'No relationship of contact'],
      [contacts('inner', linkOf('systemuser', 'systemuserid', 'ownerid', 'inner', NAMED)), 'inside a list'],
      [contacts('outer', linkOf('systemuser', 'systemuserid', 'ownerid', 'inner')), 'filters the rows of an outer link'],
      [filterOf(contacts('any', '<attribute name="name"/>')), 'only filters'],
      [filterOf(contacts('all')), 'without a filter'],
      [linkOf('accountleads', 'accountid', 'accountid'), 'no rows of the intersect table']
    ])('gives a reason for what a list does not say: %s', (body, reason) => {
      expect(reasonsOf(body)).toContain(reason);
    });
  });

  it('asks for the lists it lacks', () => {
    const result = convert(fetchOf(contacts('outer')), { ...ODATA_METADATA, relationships: () => ({ state: 'missing' }) });

    expect(result).toMatchObject({ kind: 'needs', needs: [{ key: { kind: 'relationships', entityName: 'account' } }] });
  });

  it('says what List rows cannot take', () => {
    const query = queryOf(`<order attribute="primarycontactid"/>${filterOf(condition('name', 'eq', '50%'))}`);

    expect(query.listRowsReasons.map(reason => reason.message)).toEqual([
      `List rows cannot sort by the lookup 'primarycontactid'.`, `Power Automate may read '%' in a value as the start of an escape.`
    ]);
  });
});
