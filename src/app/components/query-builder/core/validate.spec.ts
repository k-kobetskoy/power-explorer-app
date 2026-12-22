import {
  COLUMN_ENTITY_COULD_NOT_BE_CHECKED,
  LINK_ENTITY_COULD_NOT_BE_CHECKED,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED
} from '../services/attribute-services/validators/consequence-errors';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { ATTRIBUTE_RULES } from './attribute-rules';
import { NO_METADATA } from './metadata';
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

describe('validate', () => {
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
