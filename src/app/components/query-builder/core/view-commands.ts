/** Commands of the view only: they never change the query, so they never ask and make no undo step. */
import { Command, changeState, nodeOf, subtreeIds } from './command';
import { indexOf } from './tree-index';

export const select = (id: string): Command => state => ({ state: nodeOf(state, id) ? changeState(state, { selectedId: id }) : state });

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
