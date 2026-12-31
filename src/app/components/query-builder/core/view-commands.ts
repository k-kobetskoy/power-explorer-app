/** Commands of the view only: they never change the query, so they never ask and make no undo step. */
import { BuilderState, Command, changeState, nodeOf, subtreeIds } from './command';
import { ModelNode } from './model-node';
import { indexOf } from './tree-index';

export const select = (id: string): Command => state => ({ state: nodeOf(state, id) ? changeState(state, { selectedId: id }) : state });

/** Selects the node and opens the nodes above it, so that the tree shows it. */
export function revealed(state: BuilderState, id: string): BuilderState {
  const { parentOf } = indexOf(state.tree);
  const above: string[] = [];
  for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent.id)) {
    above.push(parent.id);
  }
  return changeState(state, { selectedId: id, expand: above });
}

export const reveal = (id: string): Command => state => ({ state: nodeOf(state, id) ? revealed(state, id) : state });

/** Closing a node around the selection selects the node. */
export const toggleExpanded = (id: string): Command => state => {
  const node = nodeOf(state, id);
  if (!node?.children.length) return { state };

  if (state.collapsedIds.has(id)) return { state: changeState(state, { expand: [id] }) };

  return {
    state: changeState(state, { collapse: [id], selectedId: subtreeIds(node).includes(state.selectedId) ? id : undefined })
  };
};

export const expandAll = (): Command => state =>
  ({ state: changeState(state, { expand: indexOf(state.tree).nodes.filter(node => node.children.length).map(node => node.id) }) });

/** The fetch and the entity stay open. The selection moves up to the nearest node that is still shown. */
export const collapseAll = (): Command => state => {
  const { nodes, parentOf } = indexOf(state.tree);
  const parents = nodes.filter(node => node.children.length);
  const staysOpen = (id: string, tag: string) => id === state.tree.id || tag === 'entity';

  const next = changeState(state, {
    expand: parents.filter(node => staysOpen(node.id, node.tag)).map(node => node.id),
    collapse: parents.filter(node => !staysOpen(node.id, node.tag)).map(node => node.id)
  });

  let selectedId = next.selectedId;
  for (let parent = parentOf.get(selectedId); parent; parent = parentOf.get(parent.id)) {
    if (next.collapsedIds.has(parent.id)) selectedId = parent.id;
  }

  return { state: changeState(next, { selectedId }) };
};

/** The nodes the tree shows, top to bottom: nothing under a closed node. */
function shownNodes({ tree, collapsedIds }: BuilderState): ModelNode[] {
  const shown = (node: ModelNode): ModelNode[] => [node, ...(collapsedIds.has(node.id) ? [] : node.children.flatMap(shown))];
  return shown(tree);
}

export type TreeStep = 'next' | 'previous' | 'first' | 'last' | 'right' | 'left';

/** The keys of the tree. Right opens a node, then goes into it. Left closes it, then goes to the parent. */
export const navigate = (step: TreeStep): Command => (state, newId) => {
  const nodes = shownNodes(state);
  const { byId, parentOf } = indexOf(state.tree);
  const current = byId.get(state.selectedId)!;
  const index = nodes.indexOf(current);
  const open = current.children.length > 0 && !state.collapsedIds.has(current.id);
  const parent = parentOf.get(current.id);
  const to = (node: ModelNode | undefined) => node ? select(node.id)(state, newId) : { state };
  const toggle = () => toggleExpanded(current.id)(state, newId);

  switch (step) {
    case 'next': return to(nodes[index + 1]);
    case 'previous': return to(nodes[Math.max(index - 1, 0)]);
    case 'first': return to(nodes[0]);
    case 'last': return to(nodes[nodes.length - 1]);
    case 'right': return current.children.length && !open ? toggle() : to(current.children[0]);
    case 'left': return open && parent ? toggle() : to(parent);
  }
};
