/**
 * The state of the builder and what a command is. A command is a pure function: it returns the next state, or the
 * state it was given when there is nothing to do (also for a node that is not there).
 */
import { IdSource, ModelNode } from './model-node';
import { indexOf } from './tree-index';
import { remove } from './tree-operations';

export interface BuilderState {
  readonly tree: ModelNode;
  readonly selectedId: string;
  /** The closed nodes. A new node is open without any write. */
  readonly collapsedIds: ReadonlySet<string>;
  /** +1 each time the whole query is replaced: Undo, Redo, reset and Parse. */
  readonly epoch: number;
}

export interface CommandResult {
  readonly state: BuilderState;
  /** The nodes the user added with "add": their forms do not show missing values yet. */
  readonly added?: readonly string[];
}

export type Command = (state: BuilderState, newId: IdSource) => CommandResult;

export interface StateChanges {
  tree?: ModelNode;
  selectedId?: string;
  /** Nodes that have to be open. */
  expand?: readonly string[];
  /** Nodes that have to be closed. */
  collapse?: readonly string[];
}

export function changeState(state: BuilderState, changes: StateChanges): BuilderState {
  const tree = changes.tree ?? state.tree;
  const selectedId = changes.selectedId ?? state.selectedId;
  const collapsedIds = changedSet(state.collapsedIds, changes.collapse ?? [], changes.expand ?? []);

  if (tree === state.tree && selectedId === state.selectedId && collapsedIds === state.collapsedIds) return state;

  return { tree, selectedId, collapsedIds, epoch: state.epoch };
}

export function nodeOf(state: BuilderState, id: string): ModelNode | undefined {
  return indexOf(state.tree).byId.get(id);
}

/**
 * Removes the nodes with their subtrees. The selection ends up as if they went one after the other: a selection
 * that goes with one of them moves to the sibling before it, or to its parent.
 */
export function removeNodes(state: BuilderState, ids: readonly string[]): BuilderState {
  const tree = remove(state.tree, ids);
  if (tree === state.tree) return state;

  const { byId, parentOf } = indexOf(state.tree);
  const gone = new Set<string>();
  let selectedId = state.selectedId;

  for (const id of ids) {
    const node = byId.get(id);
    const parent = parentOf.get(id);
    if (!node || !parent || gone.has(id)) continue;

    const subtree = subtreeIds(node);
    if (subtree.includes(selectedId)) {
      let at = parent.children.indexOf(node) - 1;
      while (at >= 0 && gone.has(parent.children[at].id)) at--;
      selectedId = (parent.children[at] ?? parent).id;
    }
    subtree.forEach(removed => gone.add(removed));
  }

  return changeState(state, { tree, selectedId, expand: [...gone] });
}

export function previousOrParent(tree: ModelNode, id: string): string {
  const parent = indexOf(tree).parentOf.get(id)!;
  const at = parent.children.findIndex(child => child.id === id);
  return (parent.children[at - 1] ?? parent).id;
}

export function subtreeIds(node: ModelNode): string[] {
  return [node.id, ...node.children.flatMap(subtreeIds)];
}

function changedSet(set: ReadonlySet<string>, add: readonly string[], drop: readonly string[]): ReadonlySet<string> {
  const added = add.filter(id => !set.has(id));
  const dropped = drop.filter(id => set.has(id));
  if (!added.length && !dropped.length) return set;

  const next = new Set([...set, ...added]);
  dropped.forEach(id => next.delete(id));
  return next;
}
