/** The value nodes of a condition of the old tree, for specs. */
import { ValueAttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';

export function valueNodes(condition: QueryNode): QueryNode[] {
  const nodes: QueryNode[] = [];
  for (let node = condition.next; node && node.level > condition.level; node = node.next) {
    if (node.parent === condition) nodes.push(node);
  }
  return nodes;
}

export function valueText(node: QueryNode): string {
  return node.findAttribute(ValueAttributeData.InnerText.EditorName)?.value$.value ?? '';
}
