/** What the rows of the tree panel show, and what the menu of a row offers. */
import { canAddAnotherOf } from '../core/add-another';
import { BuilderState } from '../core/command';
import { ModelNode } from '../core/model-node';
import { NodeLabel, labelOf } from '../core/node-label';
import { indexOf } from '../core/tree-index';
import { canDuplicate, moveTarget } from '../core/tree-operations';
import { NODE_TYPES, canBeTurnedOff } from '../models/node-types';

export interface TreeRow {
  readonly node: ModelNode;
  /** The fetch has none. */
  readonly parent: ModelNode | undefined;
  /** The name of the node type: Attribute, Link Entity. */
  readonly name: string;
  readonly label: NodeLabel;
  /** 0 for the fetch. */
  readonly level: number;
  /** False under a closed node. */
  readonly visible: boolean;
  /** The place among the children of the parent, from 1. */
  readonly position: number;
  readonly size: number;
  readonly expandable: boolean;
  readonly expanded: boolean;
  /** Turned off, or under a node that is. */
  readonly off: boolean;
  readonly canTurnOff: boolean;
  readonly canAddAnother: boolean;
}

export interface RowMenu {
  /** Undefined when the node of the menu is gone. */
  readonly row: TreeRow | undefined;
  readonly canDuplicate: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
}

/** One row for every node, in tree order: the hidden ones too, so that a row keeps its place when a node is closed. */
export function treeRowsOf({ tree, collapsedIds }: BuilderState): TreeRow[] {
  const index = indexOf(tree);
  const canAddAnother = canAddAnotherOf(index);
  const rows = new Map<string, TreeRow>();

  for (const node of index.nodes) {
    const parent = index.parentOf.get(node.id);
    const above = parent && rows.get(parent.id)!;

    rows.set(node.id, {
      node,
      parent,
      name: NODE_TYPES[node.tag].label,
      label: labelOf(node),
      level: above ? above.level + 1 : 0,
      visible: !above || (above.visible && above.expanded),
      position: parent ? parent.children.indexOf(node) + 1 : 1,
      size: parent ? parent.children.length : 1,
      expandable: node.children.length > 0,
      expanded: !collapsedIds.has(node.id),
      off: index.off.has(node.id),
      canTurnOff: canBeTurnedOff(node.tag),
      canAddAnother: canAddAnother(node.id)
    });
  }

  return [...rows.values()];
}

export function rowMenuOf(rows: TreeRow[], id: string): RowMenu {
  const tree = rows[0].node;
  const row = rows.find(candidate => candidate.node.id === id);

  return {
    row,
    canDuplicate: canDuplicate(tree, id),
    canMoveUp: !!moveTarget(tree, id, -1),
    canMoveDown: !!moveTarget(tree, id, 1)
  };
}
