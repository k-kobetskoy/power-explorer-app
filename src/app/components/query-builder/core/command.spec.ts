import { BuilderState, removeNodes } from './command';
import { ModelNode, createNode } from './model-node';

describe('removeNodes', () => {
  const node = (id: string, tag: ModelNode['tag'], ...children: ModelNode[]) => createNode(id, tag, { children });

  const tree = node('fetch', 'fetch', node('entity', 'entity',
    node('a1', 'attribute'),
    node('filter', 'filter',
      node('c1', 'condition', node('v1', 'value'), node('v2', 'value'), node('v3', 'value'), node('v4', 'value')),
      node('c2', 'condition'))));

  const ids = ['fetch', 'entity', 'a1', 'filter', 'c1', 'v1', 'v2', 'v3', 'v4', 'c2'];

  const state = (selectedId: string): BuilderState =>
    ({ tree, selectedId, collapsedIds: new Set(['c1', 'filter']), epoch: 0 });

  const lists = [
    ['v1', 'v2', 'v3', 'v4'],
    ['v4', 'v3', 'v2', 'v1'],
    ['v3', 'v1', 'v4'],
    ['v2', 'c1', 'v3'],
    ['c1', 'v1', 'c2'],
    ['a1', 'filter'],
    ['gone', 'fetch', 'v2', 'v2']
  ];

  it('gives the selection and the open nodes of removing them one after the other', () => {
    for (const list of lists) {
      for (const selected of ids) {
        const oneByOne = list.reduce((current, id) => removeNodes(current, [id]), state(selected));
        const atOnce = removeNodes(state(selected), list);

        expect(atOnce, `${list.join()} with ${selected} selected`).toEqual(oneByOne);
      }
    }
  });

  it('returns the state it was given when there is nothing to remove', () => {
    const before = state('c1');

    expect(removeNodes(before, [])).toBe(before);
    expect(removeNodes(before, ['gone', 'fetch'])).toBe(before);
  });
});
