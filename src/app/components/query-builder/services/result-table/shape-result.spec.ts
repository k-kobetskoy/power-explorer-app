import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { XmlParseService } from '../xml-parsing-services/xml-parse.service';
import { MatTableRawData } from '../xml-executor.service';
import { ColumnPlan, buildColumnPlan } from './column-plan';
import { aggregate, aliasedLink, outerJoin, twoAliasesAndUnaliased } from './result-columns.fixtures';
import { EntityMetadata, entitiesNeedingMetadata, shapeResult, textsReader } from './shape-result';
import { TestQuery, testQuery } from '../query-testing';

describe('result columns', () => {
  const URL = 'https://org.example.com';
  const model = (logicalName: string, displayName: string, attributeType = 'String'): [string, AttributeModel] =>
    [logicalName, { logicalName, displayName, attributeType }];
  const metadata: EntityMetadata = new Map([
    ['account', new Map([
      model('name', 'Account Name'),
      model('ownerid', 'Owner', 'Owner'),
      model('industrycode', 'Industry', 'Picklist')
    ])],
    ['contact', new Map([model('fullname', 'Full Name'), model('parentcustomerid', 'Company Name', 'Customer')])]
  ]);

  let parseService: XmlParseService;
  let nodeTree: TestQuery;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    parseService = TestBed.inject(XmlParseService);
    nodeTree = testQuery();
  });

  afterEach(() => view?.destroy());

  function plan(text: string): ColumnPlan {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    const columnPlan = buildColumnPlan(nodeTree.state.tree);
    flush();
    return columnPlan;
  }

  const shape = (text: string, rows: object[], models = metadata) => shapeResult(rows, plan(text), models, URL);
  // for queries that name no primary attributes: without metadata and primary data only the links have columns
  const shapeLinks = (body: string, rows: object[]) =>
    shape(query(body), rows, new Map([...metadata].filter(([name]) => name !== 'account')));
  const keys = (result: MatTableRawData) => Object.keys(result.header);
  const labels = (result: MatTableRawData) => Object.values(result.header).map(column => column.displayName);
  const values = (result: MatTableRawData, row = 0): unknown[] =>
    keys(result).map(key => result.rows[row].attributes.get(key)!.attributeRawValue);

  const query = (body: string) => `<fetch><entity name="account">${body}</entity></fetch>`;
  const link = (table: string, attributes: string[], alias = '', nested = '') =>
    `<link-entity name="${table}" from="a" to="b"${alias && ` alias="${alias}"`}>` +
    attributes.map(name => `<attribute name="${name}" />`).join('') + `${nested}</link-entity>`;

  describe('column plan', () => {
    it('keeps every entity node apart, in document order, with its own attributes', fakeAsync(() => {
      const columnPlan = plan(query(
        '<attribute name="name" alias="n" />' +
        link('account', ['name'], 'parent', link('contact', ['fullname'])) +
        link('account', [])));

      const attribute = (name: string, alias: string | null = null) => ({ name, alias, aggregate: null, groupBy: false });
      expect(columnPlan).toEqual({
        aggregate: false,
        entities: [
          { entityName: 'account', alias: null, linkType: null, attributes: [attribute('name', 'n')], allAttributes: false },
          { entityName: 'account', alias: 'parent', linkType: null, attributes: [attribute('name')], allAttributes: false },
          { entityName: 'contact', alias: null, linkType: null, attributes: [attribute('fullname')], allAttributes: false },
          { entityName: 'account', alias: null, linkType: null, attributes: [], allAttributes: true }
        ]
      });
      expect(entitiesNeedingMetadata(columnPlan)).toEqual(['account', 'contact']);
    }));

    it('records the link type, lower case', fakeAsync(() => {
      const columnPlan = plan(query(
        '<link-entity name="contact" from="a" to="b" link-type="MatchFirstRowUsingCrossApply"><attribute name="fullname" /></link-entity>' +
        '<link-entity name="contact" from="a" to="b"><attribute name="fullname" /></link-entity>'));

      expect(columnPlan.entities.map(entity => entity.linkType)).toEqual([null, 'matchfirstrowusingcrossapply', null]);
    }));

    it('records aggregate and groupby', fakeAsync(() => {
      const columnPlan = plan(aggregate.xml);

      expect(columnPlan.aggregate).toBe(true);
      expect(columnPlan.entities[0].attributes.map(a => `${a.alias}:${a.aggregate}:${a.groupBy}`))
        .toEqual(['AccountCount:count:false', 'Employees:sum:false', 'Owner:null:true', 'Industry:null:true']);
    }));
  });

  describe('a link that only filters the parent rows (PER-70)', () => {
    const filteringLink = '<link-entity name="contact" from="a" to="b" link-type="any"><filter><condition attribute="fullname" operator="eq" value="x" /></filter></link-entity>';
    const linkInFilter = '<filter><link-entity name="contact" from="a" to="b" link-type="not any"><filter><condition attribute="fullname" operator="eq" value="x" /></filter></link-entity></filter>';

    it('is not in the column plan, wherever it sits', fakeAsync(() => {
      const columnPlan = plan(query(`<attribute name="name" />${filteringLink}${linkInFilter}` + link('contact', ['fullname'], 'pc')));

      expect(columnPlan.entities.map(entity => entity.alias)).toEqual([null, 'pc']);
    }));

    it('leaves out the links nested in it too', fakeAsync(() => {
      const columnPlan = plan(query(
        '<link-entity name="contact" from="a" to="b" link-type="any"><link-entity name="systemuser" from="a" to="b" alias="su"><filter><condition attribute="fullname" operator="eq" value="x" /></filter></link-entity></link-entity>'));

      expect(columnPlan.entities.map(entity => entity.entityName)).toEqual(['account']);
    }));

    it('does not take the generated prefix of an unaliased link of the same table that returns columns', fakeAsync(() => {
      const result = shapeLinks(filteringLink + '<link-entity name="contact" from="a" to="b"><all-attributes /></link-entity>',
        [{ 'contact1.fullname': 'Name' }]);

      expect(keys(result)).toEqual(['contact1.fullname']);
      expect(labels(result)).toEqual(['contact.fullname']);
      expect(values(result)).toEqual(['Name']);
    }));
  });

  it('shows the columns of an aliased link in query order, with the primary id the query did not ask for last', fakeAsync(() => {
    const result = shape(aliasedLink.xml, aliasedLink.rows);

    expect(keys(result)).toEqual(['name', '_ownerid_value', 'pc.fullname', 'pc.parentcustomerid', 'pc.emailaddress1', 'accountid']);
    expect(labels(result)).toEqual(['Account Name', 'Owner', 'pc.fullname', 'pc.parentcustomerid', 'pc.emailaddress1', 'accountid']);
    expect(values(result)).toEqual(['Sample Account A', '00000000-0000-0000-0000-0000000000a1', 'Sample Contact One',
      '00000000-0000-0000-0000-000000000a01', 'contact.one@example.invalid', '00000000-0000-0000-0000-000000000a01']);
    expect(values(result, 1)[4]).toBe('');
    expect(result.rows[0].dataverseRowLink).toContain('etn=account&id=00000000-0000-0000-0000-000000000a01');
  }));

  for (const key of ['pc.parentcustomerid', 'pc._parentcustomerid_value']) {
    it(`maps a lookup inside a link returned as ${key}`, fakeAsync(() => {
      const result = shapeLinks(link('contact', ['parentcustomerid'], 'pc'), [{
        [key]: 'id-1',
        [`${key}@OData.Community.Display.V1.FormattedValue`]: 'Sample Parent',
        [`${key}@Microsoft.Dynamics.CRM.lookuplogicalname`]: 'contact'
      }]);

      expect(keys(result)).toEqual([key]);
      expect(labels(result)).toEqual(['pc.parentcustomerid']);
      expect(result.header[key].type).toBe('Customer');
      const cell = result.rows[0].attributes.get(key);
      expect(cell!.attributeFormattedValue).toBe('Sample Parent');
      expect(cell!.link).toContain('etn=contact&id=id-1');
    }));
  }

  // "contact3" if aliased links take a number, "contact1" if they do not
  for (const prefix of ['contact3', 'contact1']) {
    it(`keeps two joins of one table apart and finds an unaliased link returned as ${prefix}`, fakeAsync(() => {
      const result = shape(twoAliasesAndUnaliased.xml, twoAliasesAndUnaliased.rows(prefix));

      expect(keys(result)).toEqual(['name', 'cb.fullname', 'mb.fullname', `${prefix}.fullname`, `${prefix}.jobtitle`, 'accountid']);
      expect(labels(result)).toEqual(['Account Name', 'cb.fullname', 'mb.fullname', 'contact.fullname', 'contact.jobtitle', 'accountid']);
      expect(values(result).slice(1, 5)).toEqual(['Sample User One', 'Sample User Two', 'Sample Contact Three', 'Sample Title']);
    }));
  }

  it('does not let a self-join replace the columns of the primary entity', fakeAsync(() => {
    const result = shape(
      query('<attribute name="name" /><attribute name="accountnumber" />' + link('account', ['name'], 'parent')),
      [{ 'name': 'Child', 'accountnumber': '7', 'parent.name': 'Parent' }]);

    expect(keys(result)).toEqual(['name', 'accountnumber', 'parent.name']);
    expect(values(result)).toEqual(['Child', '7', 'Parent']);
  }));

  for (const [alias, prefix] of [[' alias="c"', 'c'], ['', 'contact1']]) {
    it(`finds the linked columns "${prefix}" that the first row does not have`, fakeAsync(() => {
      const result = shape(outerJoin.xml(alias), outerJoin.rows(prefix));

      expect(keys(result)).toEqual(['name', `${prefix}.fullname`, `${prefix}.telephone1`, 'accountid']);
      expect(values(result, 0).slice(0, 3)).toEqual(['Sample Account D', '', '']);
      expect(values(result, 1).slice(0, 3)).toEqual(['Sample Account E', 'Sample Contact Four', '000-000-0000']);
    }));
  }

  it('keeps the columns of an unaliased link that no row has a value for', fakeAsync(() => {
    const result = shape(outerJoin.xml(''), [{ name: 'A' }]);

    expect(labels(result)).toEqual(['Account Name', 'contact.fullname', 'contact.telephone1']);
    expect(keys(result).join()).not.toContain('undefined');
    expect(values(result)).toEqual(['A', '', '']);
  }));

  it('hands generated prefixes to unaliased links of one table by ascending number, nested ones included', fakeAsync(() => {
    const result = shapeLinks(
      link('contact', ['fullname'], '', link('contact', ['fullname'])) + link('contact', ['fullname']),
      [{ 'contact10.fullname': 'third', 'contact2.fullname': 'second', 'contact1.fullname': 'first' }]);

    expect(keys(result)).toEqual(['contact1.fullname', 'contact2.fullname', 'contact10.fullname']);
    expect(labels(result)).toEqual(['contact1.fullname', 'contact2.fullname', 'contact10.fullname']);
    expect(values(result)).toEqual(['first', 'second', 'third']);
  }));

  it('does not give the alias of another link to an unaliased one', fakeAsync(() => {
    const result = shapeLinks(
      link('contact', ['fullname'], 'contact1') + link('contact', ['fullname']),
      [{ 'contact1.fullname': 'aliased', 'contact2.fullname': 'unaliased' }]);

    expect(values(result)).toEqual(['aliased', 'unaliased']);
  }));

  it('matches by attributes when only one of two unaliased links of a table returned something', fakeAsync(() => {
    const result = shapeLinks(
      link('contact', ['fullname']) + link('contact', ['jobtitle']),
      [{ 'contact2.jobtitle': 'Title' }]);

    expect(labels(result)).toEqual(['contact.fullname', 'contact2.jobtitle']);
    expect(values(result)).toEqual(['', 'Title']);
  }));

  it('does not let a link without attributes take the prefix of a link that names them', fakeAsync(() => {
    const result = shapeLinks(
      link('contact', []) + link('contact', ['fullname']),
      [{ 'contact2.fullname': 'Name' }]);

    expect(keys(result)).toEqual(['contact2.fullname']);
    expect(values(result)).toEqual(['Name']);
  }));

  it('gives the prefix to the link that explains more of its properties', fakeAsync(() => {
    const result = shapeLinks(
      link('contact', ['fullname']) + link('contact', ['fullname', 'jobtitle']),
      [{ 'contact2.fullname': 'Name', 'contact2.jobtitle': 'Title' }]);

    expect(keys(result)).toEqual(['contact#1.fullname', 'contact2.fullname', 'contact2.jobtitle']);
    expect(values(result)).toEqual(['', 'Name', 'Title']);
  }));

  describe('an alias with a dot (PER-221)', () => {
    const entityOf = (result: MatTableRawData, key: string) => result.rows[0].attributes.get(key)!.entityName;

    it('keeps the columns of a link whose alias starts like the alias of an earlier link with it', fakeAsync(() => {
      const result = shapeLinks(
        link('contact', [], 'a') + link('systemuser', [], 'a.b'),
        [{ 'a.name': 'first', 'a.b.name': 'second' }]);

      expect(keys(result)).toEqual(['a.name', 'a.b.name']);
      expect(labels(result)).toEqual(['a.name', 'a.b.name']);
      expect(values(result)).toEqual(['first', 'second']);
      expect(entityOf(result, 'a.name')).toBe('contact');
      expect(entityOf(result, 'a.b.name')).toBe('systemuser');
    }));

    it('shows all columns of a link with such an alias under it', fakeAsync(() => {
      const result = shapeLinks(
        link('contact', [], 'a.b'),
        [{ 'a.b.fullname': 'Name', 'a.b._parentcustomerid_value': 'c-1' }]);

      expect(keys(result)).toEqual(['a.b._parentcustomerid_value', 'a.b.fullname']);
      expect(labels(result)).toEqual(['a.b.parentcustomerid', 'a.b.fullname']);
      expect(values(result)).toEqual(['c-1', 'Name']);
    }));

    it('fills a named attribute of a link with such an alias', fakeAsync(() => {
      const result = shapeLinks(link('contact', ['fullname'], 'a.b'), [{ 'a.b.fullname': 'Name' }]);

      expect(keys(result)).toEqual(['a.b.fullname']);
      expect(labels(result)).toEqual(['a.b.fullname']);
      expect(values(result)).toEqual(['Name']);
    }));

    it('does not read it as the generated prefix of an unaliased link', fakeAsync(() => {
      const result = shapeLinks(
        link('contact', ['fullname'], 'contact1.x') + link('contact', ['fullname']),
        [{ 'contact1.x.fullname': 'aliased', 'contact2.fullname': 'unaliased' }]);

      expect(keys(result)).toEqual(['contact1.x.fullname', 'contact2.fullname']);
      expect(values(result)).toEqual(['aliased', 'unaliased']);
    }));

    it('leaves an unaliased link empty when only the aliased one returned columns', fakeAsync(() => {
      const result = shapeLinks(
        link('contact', ['fullname'], 'contact1.x') + link('contact', ['fullname']),
        [{ 'contact1.x.fullname': 'aliased' }]);

      expect(keys(result)).toEqual(['contact1.x.fullname', 'contact#2.fullname']);
      expect(values(result)).toEqual(['aliased', '']);
    }));

    it('does not read the alias of an attribute as the generated prefix of an unaliased link', fakeAsync(() => {
      const result = shapeLinks(
        '<attribute name="name" alias="contact1.x" />' + link('contact', ['fullname']),
        [{ 'contact1.x': 'Account', 'contact2.fullname': 'Name' }]);

      expect(keys(result).slice(-2)).toEqual(['contact1.x', 'contact2.fullname']);
      expect(values(result).slice(-2)).toEqual(['Account', 'Name']);
    }));
  });

  for (const key of ['who', 'pc.who']) {
    it(`maps an aliased attribute of a link returned as ${key}`, fakeAsync(() => {
      const result = shapeLinks(
        '<link-entity name="contact" from="a" to="b" alias="pc"><attribute name="fullname" alias="who" /></link-entity>',
        [{ [key]: 'Name' }]);

      expect(keys(result)).toEqual([key]);
      expect(labels(result)).toEqual(['who']);
      expect(values(result)).toEqual(['Name']);
    }));
  }

  it('shows all primary columns and the linked ones when only the link names attributes', fakeAsync(() => {
    const result = shape(query(link('contact', ['fullname'], 'pc')), [{
      'accountid': 'a-1', 'name': 'A', '_ownerid_value': 'u-1', 'createdon': '2026-01-01', 'pc.fullname': 'Name'
    }]);

    // the primary key and createdon are not in the metadata; industrycode has no value in any row
    expect(keys(result)).toEqual(['accountid', 'createdon', 'industrycode', 'name', 'ownerid', 'pc.fullname']);
    expect(labels(result)).toEqual(['accountid', 'createdon', 'Industry', 'Account Name', 'Owner', 'pc.fullname']);
    expect(values(result)).toEqual(['a-1', '2026-01-01', '', 'A', 'u-1', 'Name']);
  }));

  for (const [alias, prefix] of [[' alias="pc"', 'pc'], ['', 'contact1']]) {
    it(`shows the linked columns "${prefix}" when no node names attributes`, fakeAsync(() => {
      const result = shape(
        query(`<link-entity name="contact" from="a" to="b"${alias} />`),
        [
          { accountid: 'a-1', [`${prefix}.fullname`]: 'Name' },
          { accountid: 'a-2', [`${prefix}._parentcustomerid_value`]: 'c-1' }
        ]);

      expect(keys(result).slice(-2)).toEqual([`${prefix}._parentcustomerid_value`, `${prefix}.fullname`]);
      const linkName = prefix === 'pc' ? 'pc' : 'contact';
      expect(labels(result).slice(-2)).toEqual([`${linkName}.parentcustomerid`, `${linkName}.fullname`]);
      expect(values(result, 0).slice(-2)).toEqual(['', 'Name']);
      expect(values(result, 1).slice(-2)).toEqual(['c-1', '']);
    }));
  }

  it('puts the block of all primary columns before the columns of the links', fakeAsync(() => {
    const result = shape(
      query('<link-entity name="contact" from="a" to="b" alias="pc"><attribute name="fullname" alias="a_who" /></link-entity>'),
      [{ a_who: 'Name', accountid: 'a-1', name: 'A' }]);

    expect(keys(result)).toEqual(['accountid', 'industrycode', 'name', 'ownerid', 'a_who']);
  }));

  const aliasedLikePrimary = (name: string) =>
    query(`<link-entity name="contact" from="a" to="b" alias="pc"><attribute name="${name}" alias="${name}" /></link-entity>`);

  it('does not let an empty primary column hide a link attribute aliased like a primary one', fakeAsync(() => {
    const result = shape(aliasedLikePrimary('name'), [{ accountid: 'a-1', name: 'linked' }]);

    expect(keys(result)).toEqual(['accountid', 'industrycode', 'ownerid', 'name']);
    expect(labels(result)).toEqual(['accountid', 'Industry', 'Owner', 'name']);
    expect(values(result)).toEqual(['a-1', '', '', 'linked']);
  }));

  it('keeps both a primary lookup and a link attribute aliased like it', fakeAsync(() => {
    const result = shape(aliasedLikePrimary('ownerid'), [{ _ownerid_value: 'primary', ownerid: 'linked' }]);

    expect(keys(result)).toEqual(['industrycode', 'name', '_ownerid_value', 'ownerid']);
    expect(labels(result)).toEqual(['Industry', 'Account Name', 'Owner', 'ownerid']);
    expect(values(result)).toEqual(['', '', 'primary', 'linked']);
  }));

  it('adds no columns for the nodes of an aggregate query that name no attributes', fakeAsync(() => {
    const result = shape(
      '<fetch aggregate="true"><entity name="account">' +
      '<link-entity name="contact" from="a" to="b" alias="c"><attribute name="contactid" alias="cnt" aggregate="count" /></link-entity>' +
      '<link-entity name="systemuser" from="a" to="b" />' +
      '</entity></fetch>',
      [{ cnt: 5 }]);

    expect(keys(result)).toEqual(['cnt']);
    expect(values(result)).toEqual([5]);
  }));

  it('maps a primary lookup that has no metadata', fakeAsync(() => {
    const result = shape(query('<attribute name="ownerid" />'), [{ _ownerid_value: 'u-1' }], new Map());

    expect(keys(result)).toEqual(['_ownerid_value']);
    expect(labels(result)).toEqual(['ownerid']);
    expect(values(result)).toEqual(['u-1']);
  }));

  it('labels each column of an attribute requested twice with its own alias', fakeAsync(() => {
    const result = shape(
      query('<attribute name="name" alias="first" /><attribute name="name" alias="second" />'),
      [{ first: 'A', second: 'A' }]);

    expect(labels(result)).toEqual(['first', 'second']);
    expect(Object.values(result.header).map(column => column.logicalName)).toEqual(['first', 'second']);
  }));

  it('shows what it cannot map under the original name, last, without annotations', fakeAsync(() => {
    const result = shape(query('<attribute name="name" />'), [
      { '@odata.etag': 'W/"1"', 'name': 'A' },
      {
        '@odata.etag': 'W/"2"', 'name': 'B', 'AccountId': 'x',
        'other.thing': 1, 'other.thing@OData.Community.Display.V1.FormattedValue': '1.00'
      }
    ]);

    expect(keys(result)).toEqual(['name', 'AccountId', 'other.thing']);
    expect(labels(result)).toEqual(['Account Name', 'AccountId', 'other.thing']);
    expect(values(result, 1)).toEqual(['B', 'x', 1]);
    expect(result.rows[1].attributes.get('other.thing')!.attributeFormattedValue).toBe('1.00');
  }));

  it('shows aggregate columns in query order without record links', fakeAsync(() => {
    const result = shape(aggregate.xml, aggregate.rows);

    expect(keys(result)).toEqual(['AccountCount', 'Employees', 'Owner', 'Industry']);
    expect(labels(result)).toEqual(['AccountCount', 'Employees', 'Owner', 'Industry']);
    expect(values(result, 1)).toEqual([1, 0, '00000000-0000-0000-0000-0000000000b1', '']);
    expect(result.rows.map(row => row.dataverseRowLink)).toEqual(['', '']);
    expect(result.rows[0].attributes.get('Owner')!.link).toContain('etn=systemuser');
  }));

  it('has no record link when an aggregate alias is the name of the primary id', fakeAsync(() => {
    const result = shape(
      '<fetch aggregate="true"><entity name="account"><attribute name="name" alias="accountid" aggregate="count" /></entity></fetch>',
      [{ accountid: 3 }]);

    expect(result.rows[0].dataverseRowLink).toBe('');
  }));

  it('has no record link for distinct rows', fakeAsync(() => {
    const result = shape('<fetch distinct="true"><entity name="account"><attribute name="name" /></entity></fetch>', [{ name: 'A' }]);

    expect(result.rows[0].dataverseRowLink).toBe('');
  }));

  it('links a row by an aliased primary id', fakeAsync(() => {
    const result = shape(query('<attribute name="accountid" alias="id" />'), [{ id: 'a-1' }]);

    expect(result.rows[0].dataverseRowLink).toContain('id=a-1');
  }));

  describe('a link of type matchfirstrowusingcrossapply (PER-149)', () => {
    const column = (logicalName: string, displayName: string, attributeType: string, schemaName: string): [string, AttributeModel] =>
      [logicalName, { logicalName, displayName, attributeType, schemaName }];
    const crossMetadata: EntityMetadata = new Map([
      ['account', new Map([column('name', 'Account Name', 'String', 'name')])],
      ['contact', new Map([
        column('fullname', 'Full Name', 'String', 'FullName'),
        column('name', 'Name', 'String', 'Name'),
        column('parentcustomerid', 'Company Name', 'Customer', 'ParentCustomerId')
      ])]
    ]);
    const crossApply = (attributes: string, alias = '') =>
      `<link-entity name="contact" from="a" to="b" link-type="matchfirstrowusingcrossapply"${alias && ` alias="${alias}"`}>${attributes}</link-entity>`;
    const cross = (body: string, rows: object[], models = crossMetadata) => shape(query(body), rows, models);

    it('fills a named column from the key without a prefix', fakeAsync(() => {
      const result = cross('<attribute name="name" />' + crossApply('<attribute name="fullname" />'), [{ name: 'Sample Account', FullName: 'Sample Contact' }]);

      expect(keys(result)).toEqual(['name', 'FullName']);
      expect(labels(result)).toEqual(['Account Name', 'contact.fullname']);
      expect(values(result)).toEqual(['Sample Account', 'Sample Contact']);
    }));

    it('names the column after the link alias, which Dataverse leaves out of the key', fakeAsync(() => {
      const result = cross('<attribute name="name" />' + crossApply('<attribute name="fullname" />', 'c'), [{ name: 'Sample Account', FullName: 'Sample Contact' }]);

      expect(labels(result)).toEqual(['Account Name', 'c.fullname']);
      expect(values(result)).toEqual(['Sample Account', 'Sample Contact']);
    }));

    it('does not take the column of the primary entity that differs only by case, and shows no raw key as an extra column', fakeAsync(() => {
      const result = cross('<attribute name="name" />' + crossApply('<attribute name="name" />'), [{ name: 'Sample Account', Name: 'Sample Contact' }]);

      expect(keys(result)).toEqual(['name', 'Name']);
      expect(labels(result)).toEqual(['Account Name', 'contact.name']);
      expect(values(result)).toEqual(['Sample Account', 'Sample Contact']);
    }));

    it('keeps the lookup value and its record link', fakeAsync(() => {
      const result = cross(crossApply('<attribute name="parentcustomerid" />'), [{
        ParentCustomerId: 'id-1',
        'ParentCustomerId@OData.Community.Display.V1.FormattedValue': 'Sample Parent',
        'ParentCustomerId@Microsoft.Dynamics.CRM.lookuplogicalname': 'account'
      }]);

      const cell = result.rows[0].attributes.get('ParentCustomerId');
      expect(cell!.attributeRawValue).toBe('id-1');
      expect(cell!.attributeFormattedValue).toBe('Sample Parent');
      expect(cell!.link).toContain('etn=account&id=id-1');
    }));

    it('leaves the column empty, under its own title, when no row has the property', fakeAsync(() => {
      const result = cross('<attribute name="name" />' + crossApply('<attribute name="fullname" />'), [{ name: 'Sample Account' }]);

      expect(labels(result)).toEqual(['Account Name', 'contact.fullname']);
      expect(values(result)).toEqual(['Sample Account', '']);
    }));

    it('shows the raw key as an extra column when the metadata has no SchemaName', fakeAsync(() => {
      const withoutSchemaName: EntityMetadata = new Map([...crossMetadata, ['contact', new Map([model('fullname', 'Full Name')])]]);
      const result = cross('<attribute name="name" />' + crossApply('<attribute name="fullname" />'), [{ name: 'Sample Account', FullName: 'Sample Contact' }], withoutSchemaName);

      expect(labels(result)).toEqual(['Account Name', 'contact.fullname', 'FullName']);
    }));

    describe('with <all-attributes/> (PER-191)', () => {
      const row = {
        name: 'Sample Account',
        FullName: 'Sample Contact',
        Name: 'Sample Name',
        ParentCustomerId: 'id-1',
        'ParentCustomerId@Microsoft.Dynamics.CRM.lookuplogicalname': 'account'
      };

      it('shows the columns of the link under its table, not among the columns of the main entity', fakeAsync(() => {
        const result = cross('<attribute name="name" />' + crossApply('<all-attributes />'), [row]);

        expect(keys(result)).toEqual(['name', 'FullName', 'Name', 'ParentCustomerId']);
        expect(labels(result)).toEqual(['Account Name', 'contact.fullname', 'contact.name', 'contact.parentcustomerid']);
        expect(values(result)).toEqual(['Sample Account', 'Sample Contact', 'Sample Name', 'id-1']);
        expect(result.rows[0].attributes.get('ParentCustomerId')!.link).toContain('etn=account&id=id-1');
      }));

      it('takes the keys before the all-attributes block of the main entity', fakeAsync(() => {
        const result = cross('<all-attributes />' + crossApply('<all-attributes />'), [row]);

        expect(labels(result)).toEqual(['Account Name', 'contact.fullname', 'contact.name', 'contact.parentcustomerid']);
        expect(keys(result).map(key => result.rows[0].attributes.get(key)!.entityName)).toEqual(['account', 'contact', 'contact', 'contact']);
      }));

      it('names the columns after the link alias', fakeAsync(() => {
        const result = cross(crossApply('<all-attributes />', 'c'), [row]);

        // a query without attributes of the main entity returns all of its columns, so the main block takes its own key
        expect(labels(result)).toEqual(['Account Name', 'c.fullname', 'c.name', 'c.parentcustomerid']);
      }));

      it('leaves a column of the named attributes where it is', fakeAsync(() => {
        const result = cross(crossApply('<attribute name="name" /><all-attributes />'), [row]);

        expect(labels(result)).toEqual(['Account Name', 'contact.name', 'contact.fullname', 'contact.parentcustomerid']);
      }));

      it('leaves a column without a SchemaName in the metadata to the main entity, as before', fakeAsync(() => {
        const withoutSchemaName: EntityMetadata = new Map([...crossMetadata, ['contact', new Map([
          model('fullname', 'Full Name'), column('name', 'Name', 'String', 'Name')
        ])]]);
        const result = cross(crossApply('<all-attributes />'), [{ FullName: 'Sample Contact', Name: 'Sample Name' }], withoutSchemaName);

        expect(labels(result)).toEqual(['FullName', 'Account Name', 'contact.name']);
      }));

      it('asks for the metadata of a link that has only <all-attributes/>', fakeAsync(() => {
        const columnPlan = plan(query(crossApply('<all-attributes />') + link('businessunit', []) + '<link-entity name="team" from="a" to="b"><all-attributes /></link-entity>'));

        expect(entitiesNeedingMetadata(columnPlan)).toEqual(['account', 'contact']);
      }));
    });

    it('reads the same cell from a row every time: a value, a lookup, none and a linked one', fakeAsync(() => {
      const owner = '_ownerid_value';
      const result = shape(query('<attribute name="name" /><attribute name="ownerid" />' + link('contact', ['fullname'], 'c')), [
        {
          name: 'Contoso',
          [owner]: 'owner-id',
          [`${owner}@OData.Community.Display.V1.FormattedValue`]: 'Sample Owner',
          [`${owner}@Microsoft.Dynamics.CRM.lookuplogicalname`]: 'systemuser',
          'c.fullname': 'Sample Contact'
        },
        {}
      ]);
      const cell = (row: number, key: string) => result.rows[row].attributes.get(key);

      expect(cell(0, owner)).toEqual(expect.objectContaining({
        attributeRawValue: 'owner-id', attributeFormattedValue: 'Sample Owner', lookupLogicalName: 'systemuser',
        link: `${URL}/main.aspx?forceUCI=1&pagetype=entityrecord&etn=systemuser&id=owner-id`
      }));
      expect(cell(0, owner)).toEqual(cell(0, owner));
      expect(cell(0, 'c.fullname')!.attributeRawValue).toBe('Sample Contact');
      expect(cell(1, owner)!.attributeRawValue).toBe('');
      expect(cell(1, owner)!.link).toBeUndefined();
      expect(cell(0, 'no such column')).toBeUndefined();
    }));

    it('reads the texts of columns as their cells show them, with formatted and with raw values', fakeAsync(() => {
      const owner = '_ownerid_value';
      const result = shape(query('<attribute name="name" /><attribute name="ownerid" />'), [
        { name: 'Contoso', [owner]: 'owner-id', [`${owner}@OData.Community.Display.V1.FormattedValue`]: 'Sample Owner' },
        {}
      ]);
      const texts = (formatted: boolean) => {
        const read = textsReader(['name', owner, 'no such column'], formatted);
        return result.rows.map(row => read(row.attributes));
      };

      expect(texts(true)).toEqual([['Contoso', 'Sample Owner', ''], ['', '', '']]);
      expect(texts(false)).toEqual([['Contoso', 'owner-id', ''], ['', '', '']]);
    }));

    it('still reads the prefix of an inner link of the same table', fakeAsync(() => {
      const result = shapeLinks(link('contact', ['fullname'], 'c'), [{ 'c.fullname': 'Sample Contact' }]);

      expect(keys(result)).toEqual(['c.fullname']);
      expect(values(result)).toEqual(['Sample Contact']);
    }));
  });
});
