import { NodeTag } from '../models/node-types';
import { ModelNode, createNode } from './model-node';
import { indexOf } from './tree-index';

const node = (id: string, tag: NodeTag, attributes: Record<string, string> = {}, ...children: ModelNode[]): ModelNode =>
  createNode(id, tag, { attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })), children });

const off = (source: ModelNode): ModelNode => ({ ...source, disabled: true });

const tree = node('fetch', 'fetch', {},
  node('entity', 'entity', { name: 'account' },
    node('l1', 'link-entity', { name: 'contact', alias: 'c' },
      node('l2', 'link-entity', { name: 'task', alias: 'c' })),
    off(node('l3', 'link-entity', { name: 'lead', alias: 'c' },
      node('l4', 'link-entity', { name: 'email' }))),
    node('filter', 'filter', {},
      node('condition', 'condition', { attribute: 'name' }))));

const ids = (nodes: readonly ModelNode[]): string[] => nodes.map(item => item.id);

describe('Tree index', () => {
  const index = indexOf(tree);

  it('lists the nodes in document order', () => {
    expect(ids(index.nodes)).toEqual(['fetch', 'entity', 'l1', 'l2', 'l3', 'l4', 'filter', 'condition']);
  });

  it('knows what is turned off, itself or by a node above', () => {
    expect([...index.off]).toEqual(['l3', 'l4']);
    expect(ids(index.active)).toEqual(['fetch', 'entity', 'l1', 'l2', 'filter', 'condition']);
    expect(ids(index.links)).toEqual(['l1', 'l2']);
    expect(ids(index.offLinks)).toEqual(['l3', 'l4']);
  });

  it('keeps every link of an alias', () => {
    expect([...index.linksByAlias.keys()]).toEqual(['c']);
    expect(ids(index.linksByAlias.get('c')!)).toEqual(['l1', 'l2', 'l3']);
  });

  it('knows the parent, the owner and the main entity', () => {
    expect(index.byId.get('condition')!.tag).toBe('condition');
    expect(index.parentOf.get('condition')!.id).toBe('filter');
    expect(index.parentOf.has('fetch')).toBe(false);
    expect(index.ownerOf.get('condition')!.id).toBe('entity');
    expect(index.ownerOf.get('l2')!.id).toBe('l1');
    expect(index.ownerOf.has('entity')).toBe(false);
    expect(index.main!.id).toBe('entity');
  });

  it('is built once for a tree', () => {
    expect(indexOf(tree)).toBe(index);
  });
});
