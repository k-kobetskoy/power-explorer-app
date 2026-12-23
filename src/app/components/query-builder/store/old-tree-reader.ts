import { createNode, ModelNode } from '../core/model-node';
import { NodeTag } from '../models/node-types';
import { QueryNode } from '../models/query-node';

export interface OldTreeContent {
  tree: ModelNode;
  ids: ReadonlySet<string>;
  collapsedIds: ReadonlySet<string>;
}

/** The old linked tree as the plain tree of the new model. */
export function readOldTree(root: QueryNode): OldTreeContent {
  const ids = new Set<string>();
  const collapsedIds = new Set<string>();
  const childrenByParent = new Map<QueryNode, QueryNode[]>();

  for (let node: QueryNode | null | undefined = root; node; node = node.next) {
    ids.add(node.id);
    if (!node.isExpanded) collapsedIds.add(node.id);

    if (node.parent) {
      const siblings = childrenByParent.get(node.parent);
      if (siblings) siblings.push(node);
      else childrenByParent.set(node.parent, [node]);
    }
  }

  const read = (node: QueryNode): ModelNode => createNode(node.id, node.tagName as NodeTag, {
    // A number input of a form writes a number, or null, into the old tree
    attributes: node.attributes$.value.map(attribute => ({ name: attribute.editorName, value: String(attribute.value$.value ?? '') })),
    children: childrenByParent.get(node)?.map(read),
    comments: node.comments && { before: [...node.comments.before], after: [...node.comments.after], inside: [...node.comments.inside] },
    disabled: node.disabled
  });

  return { tree: read(root), ids, collapsedIds };
}
