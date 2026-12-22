// PER-236 prototype. Old to new: reads the old linked list and keeps the objects of unchanged subtrees.
import { NodeTag } from '../models/node-types';
import { NodeComments, QueryNode } from '../models/query-node';
import { ModelAttribute, ModelNode, indexOf } from './tree';

interface Open {
  node: QueryNode;
  children: ModelNode[];
}

export function readTree(root: QueryNode, previous: ModelNode | null): ModelNode {
  const known = previous ? indexOf(previous).byId : null;
  const open: Open[] = [];
  let result: ModelNode | null = null;

  const close = () => {
    const { node, children } = open.pop()!;
    const read = reconciled(node, children, known?.get(node.id));
    if (open.length) open[open.length - 1].children.push(read);
    else result = read;
  };

  for (let node: QueryNode | null | undefined = root; node; node = node.next) {
    while (open.length && open[open.length - 1].node.level >= node.level) close();
    open.push({ node, children: [] });
  }
  while (open.length) close();

  return result!;
}

function reconciled(node: QueryNode, children: ModelNode[], before: ModelNode | undefined): ModelNode {
  const attributes = node.attributes$.value;
  const disabled = node.disabled ? true : undefined;

  if (before && before.tag === node.tagName && before.disabled === disabled
    && before.children.length === children.length && before.children.every((child, i) => child === children[i])
    && before.attributes.length === attributes.length
    && before.attributes.every((attribute, i) => attribute.name === attributes[i].editorName && attribute.value === attributes[i].value$.value)
    && sameComments(before.comments, node.comments)) {
    return before;
  }

  return {
    id: node.id,
    tag: node.tagName as NodeTag,
    attributes: attributes.map((attribute): ModelAttribute => ({ name: attribute.editorName, value: attribute.value$.value })),
    children,
    ...(node.comments && { comments: copyComments(node.comments) }),
    ...(disabled && { disabled })
  };
}

function copyComments(comments: NodeComments): NodeComments {
  return { before: [...comments.before], after: [...comments.after], inside: [...comments.inside] };
}

function sameComments(a: NodeComments | undefined, b: NodeComments | undefined): boolean {
  return (['before', 'after', 'inside'] as const).every(place => {
    const first = a?.[place] ?? [];
    const second = b?.[place] ?? [];
    return first.length === second.length && first.every((comment, i) => comment === second[i]);
  });
}
