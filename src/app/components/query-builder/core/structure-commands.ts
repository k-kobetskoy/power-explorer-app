/** Commands that add, remove, copy, move and turn off nodes. */
import { AttributeNames } from '../models/constants/attribute-names';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { DEFAULT_FILTER_LINK_TYPE } from '../models/filtering-link';
import { NodeTag } from '../models/node-types';
import { Command, changeState, nodeOf, previousOrParent, removeNodes, subtreeIds } from './command';
import { IdSource, ModelAttribute, ModelNode, createNode } from './model-node';
import { indexOf } from './tree-index';
import { duplicate, insert, move, setDisabled as disable } from './tree-operations';

function defaultAttributes(tag: NodeTag, parent: ModelNode): ModelAttribute[] {
  if (tag === 'condition') {
    return [{ name: AttributeNames.conditionOperator, value: FilterStaticData.DefaultOperator }];
  }
  // Dataverse rejects a link inside a filter without one of the filter types
  return tag === 'link-entity' && parent.tag === 'filter' ? [{ name: AttributeNames.linkType, value: DEFAULT_FILTER_LINK_TYPE }] : [];
}

/** Adds an empty node and selects it. A filter comes with its first condition, which is selected instead. */
export const addNode = (parentId: string, tag: NodeTag): Command => (state, newId) => {
  const parent = nodeOf(state, parentId);
  if (!parent) return { state };

  const node = createNode(newId(), tag, { attributes: defaultAttributes(tag, parent) });
  const tree = insert(state.tree, parentId, node);
  if (tag !== 'filter') {
    return { state: changeState(state, { tree, selectedId: node.id, expand: [parentId] }), added: [node.id] };
  }

  const condition = createNode(newId(), 'condition', { attributes: defaultAttributes('condition', node) });
  return {
    state: changeState(state, { tree: insert(tree, node.id, condition), selectedId: condition.id, expand: [parentId] }),
    added: [node.id, condition.id]
  };
};

/**
 * `select`: where a removed selection goes. The delete buttons take the sibling before the node, the Delete key
 * the one after it, when the removed node itself was selected.
 */
export const removeNode = (id: string, { select = 'previous' }: { select?: 'previous' | 'next' } = {}): Command => state => {
  const parent = indexOf(state.tree).parentOf.get(id);
  if (!parent) return { state };

  const next = removeNodes(state, [id]);
  if (select === 'previous' || state.selectedId !== id) return { state: next };

  const following = parent.children[parent.children.findIndex(child => child.id === id) + 1];
  return { state: changeState(next, { selectedId: following?.id ?? previousOrParent(state.tree, id) }) };
};

/** A copy right under the node, with its closed nodes closed too. */
export const duplicateNode = (id: string): Command => (state, newId: IdSource) => {
  const tree = duplicate(state.tree, id, newId);
  if (tree === state.tree) return { state };

  const siblings = indexOf(tree).parentOf.get(id)!.children;
  const at = siblings.findIndex(child => child.id === id);
  const originals = subtreeIds(siblings[at]);
  const copies = subtreeIds(siblings[at + 1]);

  return {
    state: changeState(state, { tree, selectedId: copies[0], collapse: copies.filter((_, index) => state.collapsedIds.has(originals[index])) })
  };
};

export const moveNode = (id: string, offset: -1 | 1): Command => state => ({ state: changeState(state, { tree: move(state.tree, id, offset) }) });

export const setDisabled = (id: string, disabled: boolean): Command => state =>
  ({ state: changeState(state, { tree: disable(state.tree, id, disabled) }) });
