import { splitPastedList, splitTypedValues } from '../services/multi-value-nodes.service';
import { BuilderState } from './command';
import { addValues, textOf, valueNodesOf } from './condition-commands';
import { createNode } from './model-node';

describe('addValues', () => {
  let state: BuilderState;
  let next = 0;

  const add = (values: string[]) => state = addValues('condition', values)(state, () => `v${next++}`).state;
  const values = () => valueNodesOf(state, 'condition').map(textOf);

  beforeEach(() => {
    const tree = createNode('fetch', 'fetch', { children: [createNode('condition', 'condition')] });
    state = { tree, selectedId: 'condition', collapsedIds: new Set(), epoch: 0 };
  });

  it('drops duplicates inside one batch', () => {
    add(splitTypedValues('1, 2, 1'));
    expect(values()).toEqual(['1', '2']);
  });

  it('drops values the condition already has, ignoring case, across batches', () => {
    add(splitTypedValues('a, 2'));
    add(splitTypedValues('A, 3'));
    expect(values()).toEqual(['a', '2', '3']);
  });

  it('keeps the commas inside a value of a pasted list', () => {
    add(splitPastedList('Smith, John\r\n  Doe, Jane  \n\n\nSmith, John\n'));
    expect(values()).toEqual(['Smith, John', 'Doe, Jane']);
  });

  it('leaves the state as it was when every value is there', () => {
    add(['a', 'b']);
    const before = state;
    add(['B', 'a']);
    expect(state).toBe(before);
  });
});
