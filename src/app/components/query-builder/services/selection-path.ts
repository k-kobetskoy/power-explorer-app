import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { QueryNode } from '../models/query-node';

/** One step down the tree: the tag, and the position among the siblings that have this tag. */
export interface SelectionPathStep {
  tagName: string;
  index: number;
}

/** The steps from the root to the node. Empty for the root. */
export function selectionPathOf(node: QueryNode): SelectionPathStep[] {
  const path: SelectionPathStep[] = [];

  for (let current = node; current?.parent; current = current.parent) {
    const sameTag = childrenOf(current.parent).filter(child => child.tagName === current.tagName);
    path.unshift({ tagName: current.tagName, index: sameTag.indexOf(current) });
  }

  return path;
}

/** The node at the end of the path. When the path breaks off, the last node that was found. */
export function findNodeByPath(root: QueryNode, path: SelectionPathStep[]): QueryNode {
  let current = root;

  for (const step of path) {
    const next = childrenOf(current).filter(child => child.tagName === step.tagName)[step.index];

    if (!next) {
      break;
    }

    current = next;
  }

  return current;
}

/** The child nodes in tree order. The tree is a linked list: a node's subtree follows it with deeper levels. */
export function childrenOf(parent: QueryNode): QueryNode[] {
  const children: QueryNode[] = [];

  for (let node = parent.next; node && node.level > parent.level; node = node.next) {
    if (node.parent === parent) {
      children.push(node);
    }
  }

  return children;
}

/** The steps from the root to the node of the query. Empty for the root. */
export function selectionPathIn(tree: ModelNode, id: string): SelectionPathStep[] {
  const { byId, parentOf } = indexOf(tree);
  const path: SelectionPathStep[] = [];

  for (let node = byId.get(id), parent = parentOf.get(id); node && parent; node = parent, parent = parentOf.get(node.id)) {
    const sameTag = parent.children.filter(child => child.tag === node!.tag);
    path.unshift({ tagName: node.tag, index: sameTag.indexOf(node) });
  }

  return path;
}

/** The node at the end of the path. When the path breaks off, the last node that was found. */
export function nodeByPath(tree: ModelNode, path: SelectionPathStep[]): ModelNode {
  let current = tree;

  for (const step of path) {
    const next = current.children.filter(child => child.tag === step.tagName)[step.index];
    if (!next) break;
    current = next;
  }

  return current;
}
