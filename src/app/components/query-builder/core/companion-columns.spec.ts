import { companionWarnings } from './companion-columns';
import { Metadata, NO_METADATA } from './metadata';
import { ModelNode, attributeValue } from './model-node';
import { parse } from './parse';
import { indexOf } from './tree-index';
import { validate } from './validate';

const column = (logicalName: string, attributeType: string, attributeOf?: string) =>
  ({ logicalName, displayName: '', attributeType, ...(attributeOf && { attributeOf }) });

const COLUMNS = [
  column('name', 'String'),
  column('ownerid', 'Owner'), column('owneridname', 'String', 'ownerid'), column('owneridtype', 'EntityName', 'ownerid'),
  column('statecode', 'State'), column('statecodename', 'Virtual', 'statecode'),
  column('channels', 'MultiSelectPicklist'), column('channelsname', 'Virtual', 'channels'),
  column('entityimage', 'Image', 'entityimageid'), column('entityimage_url', 'String', 'entityimage'),
  column('entityimageid', 'Uniqueidentifier'),
  column('contract', 'File'), column('contract_name', 'String', 'contract')
];

const loaded = <T>(data: T) => ({ state: 'loaded' as const, data });

const METADATA: Metadata = {
  entities: () => loaded([{ logicalName: 'account', displayName: '', entitySetName: 'accounts', primaryIdAttribute: 'accountid' }]),
  columns: () => loaded(COLUMNS),
  joinColumns: () => loaded({ usable: COLUMNS, unsupported: [] }),
  hierarchyKeys: () => loaded([]),
  relationships: () => ({ state: 'missing' }),
  dateColumns: () => loaded({}),
  userTimeZone: () => loaded([])
};

function treeOf(body: string, aggregate = false): ModelNode {
  let last = 0;
  const parsed = parse(`<fetch${aggregate ? ' aggregate="true"' : ''}><entity name="account">${body}</entity></fetch>`,
    { newId: () => `n${++last}` });
  if ('errors' in parsed) {
    throw new Error(parsed.errors.map(error => error.message).join(' '));
  }
  return parsed.tree;
}

const errorsOf = (body: string, aggregate = false): [string | null, string][] =>
  validate(treeOf(body, aggregate), METADATA).problems.map(problem => [problem.field, problem.message]);

describe('columns the lists do not offer (PER-363)', () => {
  it('takes every readable column as a name, in attribute, condition and order', () => {
    const names = ['owneridname', 'owneridtype', 'statecodename', 'entityimage', 'contract', 'contract_name'];
    const body = names.map(name => `<attribute name="${name}" />`).join('')
      + `<filter>${names.map(name => `<condition attribute="${name}" operator="not-null" />`).join('')}</filter>`
      + names.filter(name => name !== 'entityimage').map(name => `<order attribute="${name}" />`).join('');

    expect(errorsOf(body)).toEqual([]);
  });

  it('still says that a column the entity does not have is not valid', () => {
    expect(errorsOf('<attribute name="isprivate" />')).toEqual([['name', `'isprivate' is not a valid attribute.`]]);
  });

  it('refuses the name column of a multi-select choice in condition and order, not in attribute', () => {
    expect(errorsOf('<attribute name="channelsname" />')).toEqual([]);
    expect(errorsOf('<filter><condition attribute="channelsname" operator="not-null" /></filter>'))
      .toEqual([['attribute', `Dataverse cannot filter by 'channelsname'. Use 'channels' instead.`]]);
    expect(errorsOf('<order attribute="channelsname" />'))
      .toEqual([['attribute', `Dataverse cannot sort by 'channelsname', the names of the multi-select choice column 'channels'.`]]);
  });

  it('refuses to sort by an image', () => {
    expect(errorsOf('<order attribute="entityimage" />'))
      .toEqual([['attribute', `Dataverse cannot sort by the image column 'entityimage'.`]]);
  });

  it('refuses Group by and a function on a Virtual companion', () => {
    expect(errorsOf('<attribute name="statecodename" alias="a" groupby="true" />', true))
      .toEqual([['groupby', `Dataverse cannot group by 'statecodename'. Use 'statecode' instead.`]]);
    expect(errorsOf('<attribute name="statecodename" alias="a" groupby="true" dategrouping="month" />', true))
      .toEqual([['groupby', `Dataverse cannot group by 'statecodename'. Use 'statecode' instead.`]]);
    expect(errorsOf('<attribute name="statecodename" alias="a" aggregate="countcolumn" />', true))
      .toEqual([['aggregate', `Dataverse cannot apply a function to 'statecodename'. Use 'statecode' instead.`]]);
    expect(errorsOf('<attribute name="owneridname" alias="a" groupby="true" />', true)).toEqual([]);
  });

  it('warns on an attribute whose value Dataverse does not return, not on File and Image companions', () => {
    const names = ['name', 'ownerid', 'owneridname', 'owneridtype', 'statecodename', 'channelsname', 'entityimage', 'entityimage_url', 'contract_name'];
    const tree = treeOf(names.map(name => `<attribute name="${name}" />`).join('')
      + '<link-entity name="account" from="accountid" to="accountid"><attribute name="owneridname" alias="o" /></link-entity>'
      + '<filter><condition attribute="owneridname" operator="not-null" /></filter><order attribute="owneridname" />');

    const { byId } = indexOf(tree);
    const warned = [...companionWarnings(tree, METADATA)].map(([id, list]) => [attributeValue(byId.get(id)!, 'name'), list]);

    const warning = (name: string, base: string) =>
      [name, [{ message: `Dataverse returns no value for '${name}'. Select '${base}' to see it.`, field: 'name' }]];
    expect(warned).toEqual([
      warning('owneridname', 'ownerid'), warning('owneridtype', 'ownerid'), warning('statecodename', 'statecode'),
      warning('channelsname', 'channels'), warning('owneridname', 'ownerid')
    ]);
  });

  it('says nothing about the value without metadata', () => {
    expect(companionWarnings(treeOf('<attribute name="owneridname" />'), NO_METADATA).size).toBe(0);
  });
});
