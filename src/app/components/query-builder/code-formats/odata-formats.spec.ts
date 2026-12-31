import { CodeContext, CodeLayout, CodeSection, DateZone, SectionedCodeFormat } from './code-format';
import { codeText, treeOf } from './code-format-testing';
import { BATCH_URL_LIMIT, GET_URL_LIMIT, POWER_AUTOMATE_FORMAT, WEB_API_FORMAT, lengthNotices } from './odata-formats';
import { ODATA_CONTEXT, fetchOf } from './odata-testing';

function layoutOf(format: SectionedCodeFormat, xml: string, context: CodeContext = ODATA_CONTEXT, errors = 0): CodeLayout {
  return format.layout(treeOf(xml), context, errors);
}

function sectionsOf(format: SectionedCodeFormat, xml: string, errors = 0): Map<string, CodeSection> {
  const layout = layoutOf(format, xml, ODATA_CONTEXT, errors);
  if (layout.kind !== 'sections') {
    throw new Error(JSON.stringify(layout));
  }
  return new Map(layout.sections.flatMap(block => 'note' in block ? [] : [[block.title, block] as const]));
}

const noticesOf = (format: SectionedCodeFormat, xml: string): string[] => {
  const layout = layoutOf(format, xml);
  return layout.kind === 'sections' ? layout.notices.map(notice => notice.text) : [];
};

const textOf = (sections: Map<string, CodeSection>, title: string): string => codeText(sections.get(title)!.result!);

const LIST = '<link-entity name="contact" from="parentaccountid" to="accountid" link-type="outer">'
  + '<attribute name="name"/></link-entity>';

describe('Web API URL (PER-351)', () => {
  const XML = fetchOf('<attribute name="name"/><filter><condition attribute="name" operator="eq" value="A &amp; B + #"/></filter>',
    ' top="3"');

  it('gives the address of both ways to ask', () => {
    const sections = sectionsOf(WEB_API_FORMAT, XML);

    expect(textOf(sections, 'OData URL')).toBe('https://org.example.com/api/data/v9.2/accounts'
      + '?$select=name&$filter=name%20eq%20\'A%20%26%20B%20%2B%20%23\'&$orderby=accountid&$top=3');
    const [address, fetchXml] = textOf(sections, 'FetchXML URL').split('?fetchXml=');
    expect(address).toBe('https://org.example.com/api/data/v9.2/accounts');
    expect(decodeURIComponent(fetchXml)).toContain(`value='A &amp; B + #'`);
  });

  it('keeps the FetchXML address when OData cannot express the query', () => {
    const sections = sectionsOf(WEB_API_FORMAT, fetchOf('', ' distinct="true"'));

    expect(sections.get('OData URL')!.result).toMatchObject({ kind: 'reasons' });
    expect(textOf(sections, 'FetchXML URL')).toContain('?fetchXml=');
  });

  it('keeps the FetchXML address, with a warning, for a query with errors', () => {
    const sections = sectionsOf(WEB_API_FORMAT, XML, 2);

    expect(sections.get('OData URL')!.result).toBeNull();
    expect(sections.get('FetchXML URL')!.notices!.map(notice => notice.text))
      .toEqual(['Dataverse may reject this URL until the errors are fixed.']);
  });

  it('says what differs from the result of the app', () => {
    const sections = sectionsOf(WEB_API_FORMAT,
      fetchOf(`<attribute name="name" alias="title"/>${LIST}`, ' count="50" returntotalrecordcount="true"'));

    expect(textOf(sections, 'OData URL')).toContain('&$count=true');
    expect(sections.get('OData URL')!.notices!.map(notice => notice.text)).toEqual([
      'Rows differ from Result: each account comes once, with its contact rows as a list inside.',
      'OData has no aliases: title comes as name.',
      'The page size is not part of the URL. Send the header Prefer: odata.maxpagesize=50.'
    ]);
  });

  it('says which time zone a time without one was written for', () => {
    const xml = fetchOf('<filter><condition attribute="createdon" operator="ge" value="2026-03-15T08:30"/></filter>');
    const noticesIn = (format: SectionedCodeFormat, dateZone: DateZone) => {
      const layout = layoutOf(format, xml, { ...ODATA_CONTEXT, dateZone });
      return layout.kind !== 'sections' ? []
        : [...layout.notices, ...layout.sections.flatMap(block => 'note' in block ? [] : block.notices ?? [])];
    };
    const asUtc = {
      severity: 'warning',
      text: 'Dates without a time zone are written as UTC. Result reads them in your time zone, so the rows may differ.'
    };
    const forUser = { severity: 'info', text: 'Dates without a time zone are written for your Dataverse time zone.' };

    for (const format of [WEB_API_FORMAT, POWER_AUTOMATE_FORMAT]) {
      expect(noticesIn(format, 'utc')).toEqual([asUtc]);
      expect(noticesIn(format, 'user')).toEqual([forUser]);
    }
  });

  it('encodes the plus of an offset in Filter rows, as one of a text', () => {
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT,
      fetchOf('<filter><condition attribute="createdon" operator="ge" value="2026-03-15T08:30:00+02:00"/></filter>'));

    expect(textOf(sections, 'Filter rows')).toBe('createdon ge 2026-03-15T08:30:00%2B02:00');
  });

  it('encodes the plus of the values of a query function and of an exponent', () => {
    const between = '<condition attribute="createdon" operator="between">'
      + '<value>2026-03-15T08:30:00+02:00</value><value>2026-04-15T08:30:00+02:00</value></condition>';
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT,
      fetchOf(`<filter>${between}<condition attribute="latitude" operator="eq" value="1e+5"/></filter>`));

    expect(textOf(sections, 'Filter rows')).toBe('Microsoft.Dynamics.CRM.Between(PropertyName=\'createdon\','
      + 'PropertyValues=[\'2026-03-15T08:30:00%2B02:00\',\'2026-04-15T08:30:00%2B02:00\']) and latitude eq 1e%2B5');
  });

  it('says how to send a long address', () => {
    expect(lengthNotices('x'.repeat(GET_URL_LIMIT))).toEqual([]);
    expect(lengthNotices('x'.repeat(GET_URL_LIMIT + 1))[0].text).toContain('This URL has 32,769 characters, a GET request');
    expect(lengthNotices('x'.repeat(BATCH_URL_LIMIT + 1))[0].text).toContain('Dataverse takes 32,768');
  });

  it('has one message without an environment or for an unknown table', () => {
    expect(layoutOf(WEB_API_FORMAT, XML, { ...ODATA_CONTEXT, environmentUrl: null }))
      .toMatchObject({ kind: 'message', title: 'Connect to an environment to see the URLs.' });
    expect(layoutOf(WEB_API_FORMAT, '<fetch><entity name="nothing"/></fetch>'))
      .toMatchObject({ kind: 'message', title: `This environment has no table 'nothing'.` });
  });
});

describe('Power Automate (PER-351)', () => {
  it('gives one value for each field of List rows and names the empty ones', () => {
    const layout = layoutOf(POWER_AUTOMATE_FORMAT, fetchOf(
      `<attribute name="name"/><filter><condition attribute="name" operator="eq" value="R&amp;D"/></filter>${LIST}`, ' top="3"'));
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT, fetchOf(
      `<attribute name="name"/><filter><condition attribute="name" operator="eq" value="R&amp;D"/></filter>${LIST}`, ' top="3"'));

    expect([...sections.keys()])
      .toEqual(['Table name', 'Select columns', 'Filter rows', 'Sort By', 'Expand Query', 'Row count']);
    expect(textOf(sections, 'Table name')).toBe('accounts');
    expect(textOf(sections, 'Select columns')).toBe('name');
    expect(textOf(sections, 'Filter rows')).toBe(`name eq 'R%26D'`);
    expect(textOf(sections, 'Expand Query')).toBe('contact_customer_accounts($select=name)');
    expect(textOf(sections, 'Row count')).toBe('3');
    expect(layout).toMatchObject({ kind: 'sections' });
    expect(noticesOf(POWER_AUTOMATE_FORMAT, fetchOf(LIST, ' returntotalrecordcount="true"'))).toEqual([
      'Rows differ from Result: each account comes once, with its contact rows as a list inside.',
      'List rows does not return the total record count.'
    ]);
  });

  it('gives the query as FetchXML when the fields cannot express it', () => {
    const xml = fetchOf('<attribute name="name"/>', ' distinct="true"');
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT, xml);

    expect([...sections.keys()]).toEqual(['Table name', 'Fetch Xml Query', 'Why not the separate fields']);
    expect(textOf(sections, 'Fetch Xml Query')).toContain('<entity name="account">');
    expect(sections.get('Fetch Xml Query')!.notices).toEqual([]);
    expect(noticesOf(POWER_AUTOMATE_FORMAT, xml))
      .toEqual(['The separate fields cannot express this query. Fetch Xml Query takes it whole.']);
  });

  it('warns about distinct only for a query with a link-entity that runs', () => {
    const warnings = (content: string) => sectionsOf(POWER_AUTOMATE_FORMAT, fetchOf(content, ' distinct="true"'))
      .get('Fetch Xml Query')!.notices!.map(notice => notice.text);
    const turnedOff = `<!--<link-entity name="contact" from="parentaccountid" to="accountid"/>-->`;

    expect(warnings(LIST)).toEqual(['List rows may ignore distinct. Check the result for repeated rows.']);
    expect(warnings(turnedOff)).toEqual([]);
  });

  it('warns that the flow may read a value of the FetchXML as an expression', () => {
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT,
      fetchOf('<filter><condition attribute="name" operator="eq" value="@{x}"/></filter>'));

    expect(sections.get('Fetch Xml Query')!.notices!.map(notice => notice.text))
      .toEqual([`Power Automate may read '@{' in this field as the start of an expression.`]);
  });

  it('gives an aggregate query as FetchXML', () => {
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT,
      fetchOf('<attribute name="revenue" alias="sum" aggregate="sum"/>', ' aggregate="true"'));

    expect([...sections.keys()]).toEqual(['Table name', 'Fetch Xml Query', 'Why not the separate fields']);
    expect(textOf(sections, 'Table name')).toBe('accounts');
    expect(textOf(sections, 'Fetch Xml Query')).toContain('<fetch aggregate="true">');
    expect(sections.get('Fetch Xml Query')!.notices).toEqual([]);
    expect(sections.get('Why not the separate fields')!.result).toMatchObject({
      reasons: [{ message: 'The query is an aggregate.' }, { message: 'The column is an aggregate: sum.' }]
    });
  });

  it('says that a group without a value comes without its field', () => {
    const sections = sectionsOf(POWER_AUTOMATE_FORMAT, fetchOf('<attribute name="name" alias="n" groupby="true"/>'
      + '<attribute name="revenue" alias="sum" aggregate="sum"/>', ' aggregate="true"'));

    expect(sections.get('Fetch Xml Query')!.notices)
      .toEqual([{ severity: 'info', text: 'A group without a value comes without that field.' }]);
  });
});
