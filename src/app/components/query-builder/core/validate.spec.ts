import {
  COLUMN_ENTITY_COULD_NOT_BE_CHECKED,
  LINK_ENTITY_COULD_NOT_BE_CHECKED,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED
} from './consequence-errors';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { ATTRIBUTE_RULES } from './attribute-rules';
import { Lookup, Metadata, NO_METADATA } from './metadata';
import { IdSource, ModelNode, createNode } from './model-node';
import { NODE_RULES } from './node-rules';
import { parse } from './parse';
import { validate } from './validate';

const ids = (): IdSource => {
  let last = 0;
  return () => `n${++last}`;
};

function treeOf(xml: string): ModelNode {
  const parsed = parse(xml, { newId: ids() });
  if ('errors' in parsed) {
    throw new Error(parsed.errors.map(error => error.message).join(' '));
  }
  return parsed.tree;
}

function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

const boom = () => {
  throw new Error('boom');
};

/** Every list in one state. */
function metadataIn(lookup: Lookup<never>): Metadata {
  return {
    entities: () => lookup, columns: () => lookup, joinColumns: () => lookup, hierarchyKeys: () => lookup,
    relationships: () => lookup, dateColumns: () => lookup, userTimeZone: () => lookup
  };
}

/** Each rule that reads metadata has something to read. */
const NEEDS_METADATA = '<fetch aggregate="true"><entity name="account">'
  + '<attribute name="revenue" alias="a" aggregate="sum" />'
  + '<link-entity name="contact" from="contactid" to="primarycontactid" />'
  + '<!-- off: <attribute name="name" alias="b" groupby="true" /> -->'
  + '<filter><condition attribute="accountid" operator="under" value="x" />'
  + '<condition attribute="name" operator="eq" valueof="account.name" /></filter></entity></fetch>';

describe('validate', () => {
  it('lists each missing list once, with the nodes that asked, the turned-off ones too', () => {
    const tree = treeOf(NEEDS_METADATA);
    const column = { state: 'missing' } as const;

    const { needs } = validate(tree, {
      ...metadataIn(column),
      entities: () => ({
        state: 'loaded',
        data: ['account', 'contact'].map(logicalName => ({ logicalName, displayName: '', entitySetName: '', primaryIdAttribute: '' }))
      })
    });

    expect(needs.map(need => 'entityName' in need ? `${need.kind}:${need.entityName}` : need.kind))
      .toEqual(['columns:account', 'joinColumns:contact', 'joinColumns:account']);
    expect(needs[0].nodeIds.length).toBe(4);
    for (const need of needs) {
      expect(new Set(need.nodeIds).size).toBe(need.nodeIds.length);
    }
  });

  it('reports a check that waits and gives no error for it, turned off with its node', () => {
    const { problems, checking } = validate(treeOf(NEEDS_METADATA), metadataIn({ state: 'loading' }));

    expect(problems).toEqual([]);
    expect(checking).toContainEqual({ nodeId: 'n2', field: 'name' });
    expect(checking.filter(check => check.off).map(check => check.field)).toEqual([null, 'name']);
    expect(new Set(checking.map(check => `${check.nodeId} ${check.field}`)).size).toBe(checking.length);
  });

  it('says that names, From and To could not be checked, while the other rules pass', () => {
    const tree = treeOf('<fetch><entity name="account"><attribute name="name" /><link-entity name="contact" from="a" to="b" />'
      + '<filter><condition attribute="name" operator="under" value="x" valueof="name" /></filter></entity></fetch>');
    const failed = { state: 'failed', message: 'Could not check: offline' } as const;

    const { problems, checking } = validate(tree, {
      ...metadataIn(failed),
      entities: () => ({
        state: 'loaded',
        data: ['account', 'contact'].map(logicalName => ({ logicalName, displayName: '', entitySetName: '', primaryIdAttribute: '' }))
      })
    });

    expect(checking).toEqual([]);
    expect(problems.map(({ field, message, kind }) => [field, message.replace('Only Equal', 'Operator'), kind]))
      .toEqual([
        ['name', failed.message, 'couldNotCheck'],
        ['from', failed.message, 'couldNotCheck'],
        ['to', failed.message, 'couldNotCheck'],
        ['valueof', expect.stringContaining('Operator'), 'error'],
        ['attribute', failed.message, 'couldNotCheck']
      ]);
  });

  it('writes nothing to the tree', () => {
    const tree = frozen(treeOf(generateFetchXml(200).text));

    expect(() => validate(tree, NO_METADATA)).not.toThrow();
    expect(validate(tree, NO_METADATA).problems).toEqual([]);
  });

  it('asks for a fetch at the root', () => {
    const { problems } = validate(createNode('n1', 'entity', { attributes: [{ name: 'name', value: 'account' }] }), NO_METADATA);

    expect(problems).toEqual([{ nodeId: null, field: null, message: 'Root node is required', kind: 'error' }]);
  });

  it('marks the problems of a turned-off branch', () => {
    const { problems } = validate(treeOf('<fetch><entity name="account"><!-- off: <attribute /> --></entity></fetch>'), NO_METADATA);

    expect(problems).toEqual([{ nodeId: 'n3', field: 'name', message: `Attribute 'name' is required.`, kind: 'error', off: true }]);
  });

  it('keeps the other rules when a node rule throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(NODE_RULES, 'fetchTopPaging').mockImplementation(boom);

    const { problems } = validate(treeOf('<fetch top="x"><entity /></fetch>'), NO_METADATA);

    expect(problems.map(({ nodeId, field, message, kind }) => [nodeId, field, message, kind])).toEqual([
      ['n1', null, 'Could not check: boom', 'couldNotCheck'],
      ['n1', 'top', 'Must be a whole number from 1 to 5000 (now "x").', 'error'],
      ['n2', 'name', 'Entity name is required.', 'error']
    ]);
  });

  it('puts the failure of an attribute rule on its attribute', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(ATTRIBUTE_RULES, 'positiveInteger5000').mockImplementation(boom);

    const { problems } = validate(treeOf('<fetch top="1"><entity name="account" /></fetch>'), NO_METADATA);

    expect(problems).toEqual([{ nodeId: 'n1', field: 'top', message: 'Could not check: boom', kind: 'couldNotCheck' }]);
  });

  it('says that columns, From and To could not be checked when the entity name could not', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(ATTRIBUTE_RULES, 'entityName').mockImplementation(boom);
    const tree = treeOf('<fetch><entity name="account"><attribute name="name" /><order attribute="name" />'
      + '<link-entity name="contact" from="a" to="b" /></entity></fetch>');

    const consequences = validate(tree, NO_METADATA).problems.filter(problem => problem.consequence);

    expect(consequences.map(({ field, message }) => [field, message])).toEqual([
      ['attribute', COLUMN_ENTITY_COULD_NOT_BE_CHECKED],
      ['name', PARENT_ENTITY_COULD_NOT_BE_CHECKED],
      ['from', LINK_ENTITY_COULD_NOT_BE_CHECKED],
      ['to', PARENT_ENTITY_COULD_NOT_BE_CHECKED]
    ]);
  });
});
