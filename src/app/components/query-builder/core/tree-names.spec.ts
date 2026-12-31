/** The labels of the tree with logical names, display names or both, and the lists they are read from (PER-355). */
import { Metadata, NO_METADATA } from './metadata';
import { ModelNode } from './model-node';
import { NameMode, labelOf } from './node-label';
import { parse } from './parse';
import { labellerOf, treeNamesOf } from './tree-names';
import { indexOf } from './tree-index';

function treeOf(text: string): ModelNode {
  let last = 0;
  const result = parse(text, { newId: () => `parsed-${++last}` });
  if ('errors' in result) throw new Error(result.errors.map(error => error.message).join('\n'));
  return result.tree;
}

const table = (logicalName: string, displayName: string) => ({ logicalName, displayName, entitySetName: `${logicalName}s` });
const column = (logicalName: string, displayName: string, attributeOf?: string) =>
  ({ logicalName, displayName, attributeType: 'String', attributeOf });

const TABLES = [table('account', 'Account'), table('contact', 'Contact')];
const COLUMNS: Record<string, ReturnType<typeof column>[]> = {
  account: [
    column('name', 'Account Name'), column('revenue', 'Annual Revenue'), column('createdon', 'Created On'),
    column('statecode', 'Status'), column('new_status', 'STATUS'), column('fax', 'Fax'),
    column('ownerid', 'Owner'), column('owneridname', 'Owner', 'ownerid'), column('new_nameless', '')
  ],
  contact: [column('lastname', 'Last Name')]
};

const METADATA: Metadata = {
  ...NO_METADATA,
  entities: () => ({ state: 'loaded', data: TABLES }),
  columns: entityName => ({ state: 'loaded', data: COLUMNS[entityName] ?? [] })
};

/** The label of every node, in tree order. */
function labels(query: string, mode: NameMode, metadata: Metadata = METADATA): string[] {
  const tree = treeOf(query);
  return indexOf(tree).nodes.map(node => labellerOf(tree, metadata, mode)(node).text);
}

const QUERY = `<fetch aggregate="true">
  <entity name="account">
    <attribute name="name" />
    <attribute name="revenue" alias="total" aggregate="sum" />
    <attribute name="createdon" alias="month" groupby="true" dategrouping="month" />
    <attribute name="statecode" />
    <attribute name="new_status" />
    <attribute name="fax" />
    <order alias="total" descending="true" />
    <link-entity name="contact" from="contactid" to="primarycontactid" link-type="outer" alias="c">
      <attribute name="lastname" />
    </link-entity>
    <filter>
      <condition attribute="name" operator="like" value="Contoso%" />
      <condition entityname="c" attribute="lastname" operator="not-null" />
      <condition attribute="name" operator="eq" valueof="c.lastname" />
      <condition attribute="ownerid" operator="in">
        <value>1</value>
      </condition>
    </filter>
  </entity>
</fetch>`;

describe('the labels of the tree with the names of the environment', () => {
  it('keeps the logical names as they are', () => {
    const tree = treeOf(QUERY);

    for (const node of indexOf(tree).nodes) {
      expect(labellerOf(tree, METADATA, 'logical')(node)).toBe(labelOf(node));
    }
  });

  it('shows the display names, with the logical name where two columns have one display name', () => {
    expect(labels(QUERY, 'display')).toEqual([
      'Aggregate', 'Account', 'total Desc', 'Account Name', 'Annual Revenue · sum (total)', 'Created On · by month (month)',
      'Status [statecode]', 'STATUS [new_status]', 'Fax', 'Contact outer (c)', 'Last Name', 'and',
      'Account Name like Contoso%', 'c.Last Name not-null', 'Account Name eq c.Last Name', 'Owner in', '1'
    ]);
  });

  it('shows the logical name after the display name, and once when the two are equal', () => {
    expect(labels(QUERY, 'both')).toEqual([
      'Aggregate', 'Account', 'total Desc', 'Account Name [name]', 'Annual Revenue [revenue] · sum (total)',
      'Created On [createdon] · by month (month)', 'Status [statecode]', 'STATUS [new_status]', 'Fax',
      'Contact outer (c)', 'Last Name [lastname]', 'and', 'Account Name [name] like Contoso%',
      'c.Last Name [lastname] not-null', 'Account Name [name] eq c.Last Name [lastname]', 'Owner [ownerid] in', '1'
    ]);
  });

  it('keeps the logical names of what the environment does not have or has not sent', () => {
    const unknown = `<fetch><entity name="new_table"><attribute name="name" /></entity></fetch>`;

    expect(labels(unknown, 'display')).toEqual(['Fetch', 'new_table', 'name']);
    expect(labels(QUERY, 'both', NO_METADATA)).toEqual(labels(QUERY, 'logical'));
    expect(labels(`<fetch><entity name="account"><attribute name="new_nameless" /></entity></fetch>`, 'display'))
      .toEqual(['Fetch', 'Account', 'new_nameless']);
  });

  it('names a table that an entityname or a valueof has, and not an alias', () => {
    const query = `<fetch>
      <entity name="account">
        <link-entity name="contact" from="contactid" to="primarycontactid">
          <filter>
            <condition attribute="lastname" operator="eq" valueof="account.name" />
          </filter>
        </link-entity>
        <filter>
          <condition entityname="contact" attribute="lastname" operator="not-null" />
        </filter>
      </entity>
    </fetch>`;

    expect(labels(query, 'display').filter(text => text.includes(' ')))
      .toEqual(['Last Name eq Account.Account Name', 'Contact.Last Name not-null']);
  });

  it('has the display label and then the logical one in the tooltip', () => {
    const tree = treeOf(QUERY);
    const [name] = indexOf(tree).nodes.filter(node => node.tag === 'attribute');

    for (const mode of ['display', 'both'] as const) {
      expect(labellerOf(tree, METADATA, mode)(name).named).toEqual({ display: 'Account Name', title: 'Account Name\nname' });
    }
  });

  it('cuts the label of a column into its names, its role and its alias', () => {
    const tree = treeOf(QUERY);
    const [, revenue] = indexOf(tree).nodes.filter(node => node.tag === 'attribute');

    expect(labellerOf(tree, METADATA, 'both')(revenue).parts).toEqual([
      { text: 'Annual Revenue', kind: 'name' }, { text: 'revenue', kind: 'logical' },
      { text: ' · sum', kind: 'detail' }, { text: ' (total)', kind: 'value' }
    ]);
  });
});

describe('the lists the names of the tree are read from', () => {
  const needs = (query: string, metadata = METADATA) => treeNamesOf(treeOf(query), metadata).needs();

  it('are the tables and the columns of the tables that the query names', () => {
    expect(needs(QUERY)).toEqual([
      { kind: 'entities' }, { kind: 'columns', entityName: 'account' }, { kind: 'columns', entityName: 'contact' }
    ]);
  });

  it('are the columns of a turned-off branch too', () => {
    const query = `<fetch>
      <entity name="account">
        <!--off: <link-entity name="contact" from="contactid" to="primarycontactid"><attribute name="lastname" /></link-entity> -->
      </entity>
    </fetch>`;

    expect(needs(query)).toContainEqual({ kind: 'columns', entityName: 'contact' });
  });

  it('are the tables alone until they have come, and for a table the environment does not have', () => {
    expect(needs(QUERY, { ...METADATA, entities: () => ({ state: 'loading' }) })).toEqual([{ kind: 'entities' }]);
    expect(needs(`<fetch><entity name="acc"><attribute name="name" /></entity></fetch>`)).toEqual([{ kind: 'entities' }]);
  });

  it('are none for a query that names nothing', () => {
    expect(needs('<fetch><entity /></fetch>')).toEqual([]);
  });
});
