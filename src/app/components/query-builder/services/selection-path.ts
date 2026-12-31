import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';

/** One step down the tree: the tag, and the position among the siblings that have this tag. */
export interface SelectionPathStep {
  tagName: string;
  index: number;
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
