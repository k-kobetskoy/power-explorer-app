import { ModelComments, ModelNode } from './model-node';
import { indexOf } from './tree-index';

/**
 * `next` with every subtree that equals the one of `previous` with the same id replaced by that object, so that
 * whoever compares by reference sees only what changed. When nothing differs the result is `previous`.
 */
export function reconcile(previous: ModelNode, next: ModelNode): ModelNode {
  const { byId } = indexOf(previous);

  const visit = (node: ModelNode): ModelNode => {
    const children = node.children.map(visit);
    const old = byId.get(node.id);

    if (old && sameContent(old, node) && sameItems(old.children, children)) return old;

    return sameItems(node.children, children) ? node : { ...node, children };
  };

  return visit(next);
}

/** Everything but the children. */
function sameContent(a: ModelNode, b: ModelNode): boolean {
  return a.tag === b.tag
    && a.disabled === b.disabled
    && a.attributes.length === b.attributes.length
    && a.attributes.every((attribute, index) => attribute.name === b.attributes[index].name && attribute.value === b.attributes[index].value)
    && sameComments(a.comments, b.comments);
}

function sameComments(a: ModelComments | undefined, b: ModelComments | undefined): boolean {
  return (['before', 'after', 'inside'] as const).every(place => sameItems(a?.[place] ?? [], b?.[place] ?? []));
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
