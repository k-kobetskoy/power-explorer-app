import { TestBed } from '@angular/core/testing';
import { ATTRIBUTE_RULES } from '../core/attribute-rules';
import { isFetchXmlBoolean, isFetchXmlFalse, isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { NODE_TYPES } from '../models/node-types';
import { usedSiblingNames } from '../control-panel/query-forms/helpers/hidden-suggestions';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { NodeTreeService } from './node-tree.service';
import { modelOf } from './query-model-testing';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

describe('FetchXML boolean flags', () => {
  let root: QueryNode;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    root = TestBed.inject(NodeTreeService).getNodeTree().value.root;
  });

  // These two rules read the value alone
  const accepts = (rule: 'boolean' | 'filterType', value: string) => ATTRIBUTE_RULES[rule](value, undefined!, undefined!).length === 0;

  it('reads true and 1 as on, false and 0 as off', () => {
    for (const value of ['true', '1', ' 1 ']) { expect(isFetchXmlTrue(value)).toBe(true); }
    for (const value of ['false', '0', '', null, undefined, 'yes', 'True']) { expect(isFetchXmlTrue(value)).toBe(false); }
    for (const value of ['false', '0']) { expect(isFetchXmlFalse(value)).toBe(true); }
    expect(isFetchXmlFalse('')).toBe(false);
  });

  it('accepts true, false, 1, 0 and empty as a boolean, and nothing else', () => {
    for (const value of ['true', 'false', '1', '0', '']) { expect(accepts('boolean', value), value).toBe(true); }
    for (const value of ['yes', 'True', '2']) { expect(accepts('boolean', value), value).toBe(false); }
  });

  it('accepts only lower case and / or as a filter type', () => {
    for (const value of ['and', 'or', '']) { expect(accepts('filterType', value), value).toBe(true); }
    for (const value of ['AND', 'xor', 'Or']) { expect(accepts('filterType', value), value).toBe(false); }
  });

  it('checks the flags of filter and order with the boolean rule', () => {
    const flags = (tag: 'filter' | 'order') => NODE_TYPES[tag].attributes.filter(a => a.validators?.includes('boolean')).map(a => a.name);
    expect(flags('filter')).toEqual(['isquickfindfields', 'overridequickfindrecordlimitenabled', 'overridequickfindrecordlimitdisabled']);
    expect(flags('order')).toEqual(['descending']);
  });

  it('treats aggregate="1" as an aggregate query, where no column is hidden from the suggestions', () => {
    const nodeTree = TestBed.inject(NodeTreeService);
    const [first, second] = [1, 2].map(() => nodeTree.addNode(QueryNodeData.Attribute.NodeName, root.next));
    first.setAttribute(AttributeData.Attribute.Name, 'name');
    expect([...usedSiblingNames(modelOf(root), second.id)]).toEqual(['name']);

    root.setAttribute(AttributeData.Root.Aggregate, '1');
    expect(usedSiblingNames(modelOf(root), second.id).size).toBe(0);
  });
});
