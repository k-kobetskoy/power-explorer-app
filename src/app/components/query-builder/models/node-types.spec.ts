import { AttributeNames } from './constants/attribute-names';
import { AttributeData } from './constants/attribute-data';
import { QueryNodeData } from './constants/query-node-data';
import { NODE_TAGS, NODE_TYPES, NodeTag, findNodeTypeByLabel, isAllowedXmlAttribute } from './node-types';

/** The allow-list of docs/research/2026-12-14-PER-83-fetchxml-attribute-allow-list.md, plus the attributes the app had before. */
const ALLOWED: Record<NodeTag, string[]> = {
  'fetch': ['version', 'count', 'page', 'paging-cookie', 'utc-offset', 'aggregate', 'aggregatelimit', 'distinct', 'top', 'mapping',
    'min-active-row-version', 'output-format', 'returntotalrecordcount', 'no-lock', 'latematerialize', 'useraworderby', 'datasource', 'options'],
  'entity': ['name', 'alias', 'enableprefiltering', 'prefilterparametername'],
  'attribute': ['name', 'alias', 'aggregate', 'groupby', 'dategrouping', 'usertimezone', 'distinct', 'rowaggregate', 'build', 'addedby'],
  'link-entity': ['name', 'from', 'to', 'alias', 'link-type', 'intersect', 'visible', 'enableprefiltering', 'prefilterparametername', 'fetchallentities'],
  'filter': ['type', 'hint', 'isquickfindfields', 'overridequickfindrecordlimitenabled', 'overridequickfindrecordlimitdisabled'],
  'condition': ['attribute', 'column', 'entityname', 'operator', 'value', 'valueof', 'aggregate', 'rowaggregate', 'alias', 'uiname', 'uitype', 'uihidden'],
  'value': ['uiname', 'uitype'],
  'order': ['attribute', 'alias', 'descending', 'entityname'],
};

describe('node type registry', () => {
  it('has the eight FetchXML elements the builder knows', () => {
    expect([...NODE_TAGS].sort()).toEqual(['attribute', 'condition', 'entity', 'fetch', 'filter', 'link-entity', 'order', 'value']);
  });

  for (const tag of Object.keys(ALLOWED) as NodeTag[]) {
    it(`allows exactly the attributes of <${tag}> from the allow-list`, () => {
      const registered = NODE_TYPES[tag].attributes.filter(attribute => !attribute.text).map(attribute => attribute.name);
      expect([...registered].sort()).toEqual([...ALLOWED[tag]].sort());
    });
  }

  it('lists no attribute twice on an element', () => {
    for (const tag of NODE_TAGS) {
      const names = NODE_TYPES[tag].attributes.map(attribute => attribute.name);
      expect(new Set(names).size).withContext(tag).toBe(names.length);
    }
  });

  it('compares attribute names with case', () => {
    expect(isAllowedXmlAttribute('entity', 'name')).toBeTrue();
    expect(isAllowedXmlAttribute('entity', 'Name')).toBeFalse();
    expect(isAllowedXmlAttribute('link-entity', 'showonlylookups')).toBeFalse();
  });

  it('does not take the text of a value node for an XML attribute', () => {
    expect(isAllowedXmlAttribute('value', 'valuenodeinnertext')).toBeFalse();
  });

  it('keeps the UI flag fetchallentities on the node and out of the FetchXML', () => {
    expect(AttributeData.Link.FetchAllEntities.Render).toBeFalse();
    expect(AttributeData.Link.Entity.Render).toBeTrue();
  });

  it('has every attribute name the forms use, on some element', () => {
    const registered = new Set(NODE_TAGS.flatMap(tag => NODE_TYPES[tag].attributes.map(attribute => attribute.name)));
    for (const name of Object.values(AttributeNames)) {
      expect(registered.has(name)).withContext(name).toBeTrue();
    }
  });

  it('gives the views of the forms the data of the registry', () => {
    expect(AttributeData.Link.Type).toEqual(jasmine.objectContaining({ EditorName: 'link-type', Order: 4, IgnoreFalseValues: true }));
    expect(AttributeData.Root.Top).toEqual(jasmine.objectContaining({ EditorName: 'top', Order: 1, TreeViewName: 'Top' }));
    expect(QueryNodeData.Link).toEqual({ Order: 5, Actions: ['Attribute', 'Filter', 'Order', 'Link'], NodeName: 'Link Entity', TagName: 'link-entity' });
    expect(QueryNodeData.Fetch.Actions).toEqual(['Entity']);
  });

  it('finds a node type by its label, and by the name of the "Link" action', () => {
    expect(findNodeTypeByLabel('Link Entity')?.tag).toBe('link-entity');
    expect(findNodeTypeByLabel('Link')?.tag).toBe('link-entity');
    expect(findNodeTypeByLabel('Root')).toBeUndefined();
  });
});
