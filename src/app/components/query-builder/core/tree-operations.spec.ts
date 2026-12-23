import { NodeTag } from '../models/node-types';
import { IdSource, ModelNode, createNode } from './model-node';
import { indexOf } from './tree-index';
import { duplicate, insert, move, moveTarget, remove, setAttributes, setDisabled, wrap } from './tree-operations';

const node = (id: string, tag: NodeTag, attributes: Record<string, string> = {}, ...children: ModelNode[]): ModelNode =>
  createNode(id, tag, { attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })), children });

/** An operation that writes into the tree it was given throws. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

const query = (): ModelNode => frozen(
  node('fetch', 'fetch', {},
    node('entity', 'entity', { name: 'account' },
      node('a1', 'attribute', { name: 'name' }),
      node('a2', 'attribute', { name: 'revenue' }),
      node('link', 'link-entity', { name: 'contact', alias: 'c' },
        node('a3', 'attribute', { name: 'fullname' })),
      node('filter', 'filter', {},
        node('c1', 'condition', { attribute: 'statecode', operator: 'in' },
          node('v1', 'value', { valuenodeinnertext: '1' }),
          node('v2', 'value', { valuenodeinnertext: '2' })),
        node('c2', 'condition', { attribute: 'name', operator: 'null' })))));

const ids = (): IdSource => {
  let last = 0;
  return () => `new-${++last}`;
};

const find = (root: ModelNode, id: string): ModelNode => indexOf(root).byId.get(id)!;
const childIds = (root: ModelNode, id: string): string[] => find(root, id).children.map(child => child.id);
const names = (root: ModelNode, id: string): string[] => find(root, id).attributes.map(attribute => attribute.name);

describe('createNode', () => {
  it('orders attributes by the registry, unknown ones last as given', () => {
    const link = node('l', 'link-entity', { zz: '1', alias: 'c', aa: '2', name: 'contact' });

    expect(link.attributes.map(attribute => attribute.name)).toEqual(['name', 'alias', 'zz', 'aa']);
  });

  it('orders children by type and keeps the order within a type', () => {
    const entity = node('e', 'entity', {},
      node('f', 'filter'), node('a1', 'attribute'), node('o', 'order'), node('a2', 'attribute'), node('all', 'all-attributes'));

    expect(entity.children.map(child => child.id)).toEqual(['all', 'o', 'a1', 'a2', 'f']);
  });
});

describe('Tree operations', () => {
  describe('insert', () => {
    it('adds after the last sibling of the same type', () => {
      const tree = insert(query(), 'entity', node('n', 'attribute'));

      expect(childIds(tree, 'entity')).toEqual(['a1', 'a2', 'n', 'link', 'filter']);
    });

    it('adds before the first sibling that sorts below it', () => {
      expect(childIds(insert(query(), 'entity', node('n', 'order')), 'entity')).toEqual(['n', 'a1', 'a2', 'link', 'filter']);
      expect(childIds(insert(query(), 'entity', node('n', 'all-attributes')), 'entity')).toEqual(['n', 'a1', 'a2', 'link', 'filter']);
      expect(childIds(insert(query(), 'filter', node('n', 'link-entity')), 'filter')).toEqual(['c1', 'c2', 'n']);
    });

    it('keeps the subtrees it did not go through', () => {
      const before = query();
      const after = insert(before, 'filter', node('n', 'condition'));

      expect(after).not.toBe(before);
      expect(find(after, 'link')).toBe(find(before, 'link'));
      expect(find(after, 'c1')).toBe(find(before, 'c1'));
    });

    it('returns the same tree for an unknown parent', () => {
      const tree = query();

      expect(insert(tree, 'gone', node('n', 'attribute'))).toBe(tree);
    });
  });

  describe('remove', () => {
    it('removes nodes with their subtrees', () => {
      const before = query();
      const after = remove(before, ['a1', 'c1', 'v1']);

      expect(childIds(after, 'entity')).toEqual(['a2', 'link', 'filter']);
      expect(childIds(after, 'filter')).toEqual(['c2']);
      expect(indexOf(after).byId.has('v2')).toBe(false);
      expect(find(after, 'link')).toBe(find(before, 'link'));
    });

    it('returns the same tree for the root, an unknown id and an empty list', () => {
      const tree = query();

      expect(remove(tree, ['fetch'])).toBe(tree);
      expect(remove(tree, ['gone'])).toBe(tree);
      expect(remove(tree, [])).toBe(tree);
    });
  });

  describe('move', () => {
    it('swaps with the neighbour of the same tag', () => {
      expect(childIds(move(query(), 'a2', -1), 'entity')).toEqual(['a2', 'a1', 'link', 'filter']);
      expect(childIds(move(query(), 'c1', 1), 'filter')).toEqual(['c2', 'c1']);
      expect(moveTarget(query(), 'a1', 1)!.id).toBe('a2');
    });

    it('returns the same tree where there is no such neighbour', () => {
      const tree = query();

      expect(move(tree, 'a1', -1)).toBe(tree);
      expect(move(tree, 'a2', 1)).toBe(tree);
      expect(move(tree, 'link', -1)).toBe(tree);
      expect(move(tree, 'fetch', 1)).toBe(tree);
      expect(move(tree, 'gone', 1)).toBe(tree);
      expect(moveTarget(tree, 'a2', 1)).toBeNull();
    });
  });

  describe('duplicate', () => {
    it('puts a copy with new ids right under the node', () => {
      const before = query();
      const after = duplicate(before, 'c1', ids());

      expect(childIds(after, 'filter')).toEqual(['c1', 'new-1', 'c2']);
      expect(childIds(after, 'new-1')).toEqual(['new-2', 'new-3']);
      expect(find(after, 'new-1').attributes).toEqual(find(before, 'c1').attributes);
      expect(find(after, 'c1')).toBe(find(before, 'c1'));
    });

    it('returns the same tree for the fetch, the entity, a value and an unknown id', () => {
      const tree = query();

      for (const id of ['fetch', 'entity', 'v1', 'gone']) {
        expect(duplicate(tree, id, ids())).toBe(tree);
      }
    });
  });

  describe('wrap', () => {
    it('puts the link where the node is, and the node under it', () => {
      const before = query();
      const after = wrap(before, 'link', node('pair', 'link-entity', { name: 'intersect' }));

      expect(childIds(after, 'entity')).toEqual(['a1', 'a2', 'pair', 'filter']);
      expect(childIds(after, 'pair')).toEqual(['link']);
      expect(find(after, 'link')).toBe(find(before, 'link'));
    });

    it('returns the same tree for the root and an unknown id', () => {
      const tree = query();

      expect(wrap(tree, 'fetch', node('pair', 'link-entity'))).toBe(tree);
      expect(wrap(tree, 'gone', node('pair', 'link-entity'))).toBe(tree);
    });
  });

  describe('setAttributes', () => {
    it('changes, adds and removes attributes, in registry order', () => {
      const after = setAttributes(query(), 'c2', { operator: 'eq', value: 'x', entityname: 'c', zz: '1', attribute: undefined });

      expect(names(after, 'c2')).toEqual(['entityname', 'operator', 'value', 'zz']);
      expect(find(after, 'c2').attributes[1].value).toBe('eq');
    });

    it('keeps an empty value apart from a missing one', () => {
      const after = setAttributes(query(), 'c2', { valueof: '' });

      expect(find(after, 'c2').attributes.at(-1)).toEqual({ name: 'valueof', value: '' });
    });

    it('returns the same tree when nothing changes', () => {
      const tree = query();

      expect(setAttributes(tree, 'c2', { operator: 'null', value: undefined })).toBe(tree);
      expect(setAttributes(tree, 'c2', {})).toBe(tree);
      expect(setAttributes(tree, 'gone', { operator: 'eq' })).toBe(tree);
    });
  });

  describe('setDisabled', () => {
    it('turns a node off and on again', () => {
      const off = frozen(setDisabled(query(), 'filter', true));
      const on = setDisabled(off, 'filter', false);

      expect(find(off, 'filter').disabled).toBe(true);
      expect('disabled' in find(on, 'filter')).toBe(false);
    });

    it('returns the same tree when there is nothing to change or the node cannot be turned off', () => {
      const tree = query();

      expect(setDisabled(tree, 'filter', false)).toBe(tree);
      for (const id of ['fetch', 'entity', 'v1', 'gone']) {
        expect(setDisabled(tree, id, true)).toBe(tree);
      }
    });
  });
});
