import { ModelNode, createNode } from './model-node';
import { reconcile } from './reconcile';
import { indexOf } from './tree-index';

/** A new tree of new objects every time, with the same ids. */
const query = (): ModelNode => createNode('fetch', 'fetch', {
  children: [createNode('entity', 'entity', {
    attributes: [{ name: 'name', value: 'account' }],
    comments: { before: ['one'], after: [], inside: [] },
    children: [
      createNode('a1', 'attribute', { attributes: [{ name: 'name', value: 'name' }] }),
      createNode('a2', 'attribute', { attributes: [{ name: 'name', value: 'revenue' }] })
    ]
  })]
});

const find = (root: ModelNode, id: string): ModelNode => indexOf(root).byId.get(id)!;

/** The query with one node changed, built of new objects. */
function changed(id: string, change: (node: ModelNode) => ModelNode): ModelNode {
  const visit = (node: ModelNode): ModelNode => {
    const copy = { ...node, children: node.children.map(visit) };
    return node.id === id ? change(copy) : copy;
  };
  return visit(query());
}

describe('reconcile', () => {
  it('gives the previous tree when nothing differs', () => {
    const previous = query();

    expect(reconcile(previous, query())).toBe(previous);
  });

  const changes: [string, (node: ModelNode) => ModelNode][] = [
    ['an attribute value', node => ({ ...node, attributes: [{ name: 'name', value: 'other' }] })],
    ['an attribute name', node => ({ ...node, attributes: [{ name: 'alias', value: 'revenue' }] })],
    ['a new attribute', node => ({ ...node, attributes: [...node.attributes, { name: 'alias', value: '' }] })],
    ['being turned off', node => ({ ...node, disabled: true })],
    ['a comment', node => ({ ...node, comments: { before: [], after: ['why'], inside: [] } })],
    ['the tag', node => ({ ...node, tag: 'order' })]
  ];

  for (const [name, change] of changes) {
    it(`takes a new node for ${name}, and keeps the rest`, () => {
      const previous = query();
      const result = reconcile(previous, changed('a2', change));

      expect(find(result, 'a2')).not.toBe(find(previous, 'a2'));
      expect(find(result, 'a2')).toEqual(find(changed('a2', change), 'a2'));
      expect(find(result, 'a1')).toBe(find(previous, 'a1'));
    });
  }

  it('takes a new parent when a child is gone, and keeps the other child', () => {
    const previous = query();
    const next = changed('entity', node => ({ ...node, children: [node.children[1]] }));
    const result = reconcile(previous, next);

    expect(find(result, 'entity').children.length).toBe(1);
    expect(find(result, 'a2')).toBe(find(previous, 'a2'));
  });

  it('takes a new parent when its children change places', () => {
    const previous = query();
    const result = reconcile(previous, changed('entity', node => ({ ...node, children: [node.children[1], node.children[0]] })));

    expect(result).not.toBe(previous);
    expect(find(result, 'entity').children[0]).toBe(find(previous, 'a2'));
    expect(find(result, 'entity').children[1]).toBe(find(previous, 'a1'));
  });
});
