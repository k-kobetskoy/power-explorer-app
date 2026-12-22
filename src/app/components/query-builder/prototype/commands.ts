// PER-236 prototype. Pure commands: (tree, args) -> tree. They follow what the old forms write.
import { comparesColumns } from '../models/constants/column-comparison';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { ModelNode, indexOf, updateNode, valueOf, withAttribute, withoutAttribute } from './tree';

export type Command = (tree: ModelNode) => ModelNode;

let lastId = 0;
export function newModelId(): string {
  return `model-${++lastId}`;
}

export const setAttribute = (id: string, name: string, value: string): Command =>
  tree => updateNode(tree, id, node => withAttribute(node, name, value));

export const removeAttribute = (id: string, name: string): Command =>
  tree => updateNode(tree, id, node => withoutAttribute(node, name));

/** Column of a condition. With `reset` the operator goes back to `eq` and the values go. */
export const setConditionColumn = (id: string, column: string, options: { reset: boolean }): Command =>
  tree => updateNode(tree, id, node => {
    let next = withAttribute(node, 'attribute', column);
    if (options.reset) {
      next = withoutAttribute(withoutAttribute(next, 'value'), 'valueof');
      next = withAttribute(next.children.length ? { ...next, children: [] } : next, 'operator', 'eq');
    }
    return next;
  });

export const setOperator = (id: string, operator: string): Command =>
  tree => updateNode(tree, id, node => {
    let next = withAttribute(node, 'operator', operator);
    if (!comparesColumns(operator)) next = withoutAttribute(next, 'valueof');
    if (FilterStaticData.isMultiValueOperator(operator)) return withoutAttribute(next, 'value');
    if (next.children.length) next = { ...next, children: [] };
    if (FilterStaticData.isValuelessOperator(operator)) return withoutAttribute(next, 'value');
    return valueOf(next, 'value') === undefined && valueOf(next, 'valueof') === undefined ? withAttribute(next, 'value', '') : next;
  });

/** A new link-entity between a node and its parent. */
export const wrapInLink = (id: string, newId: string, attributes: Record<string, string>): Command => tree => {
  const parent = indexOf(tree).parentOf.get(id);
  if (!parent) return tree;
  return updateNode(tree, parent.id, node => ({
    ...node,
    children: node.children.map(child => {
      if (child.id !== id) return child;
      let link: ModelNode = { id: newId, tag: 'link-entity', attributes: [], children: [child] };
      for (const [name, value] of Object.entries(attributes)) link = withAttribute(link, name, value);
      return link;
    })
  }));
};
