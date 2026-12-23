/** What the forms that still read the old tree need from it. The warnings are in core/warnings.ts. */
import { activeDescendants } from '../models/active-nodes';
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';

/** Names already taken by the other nodes of the same kind under the same entity, lower case. */
export function usedSiblingNames(node: QueryNode, root: QueryNode): Set<string> {
  const attributeName = node.tagName === QueryNodeData.Order.TagName ? AttributeNames.orderAttribute : AttributeNames.attributeName;
  const used = new Set<string>();
  const isOrder = node.tagName === QueryNodeData.Order.TagName;
  // An order column of a link-entity (entityname) is another column than the same name of the entity
  const entityOf = (n: QueryNode) => isOrder ? valueOf(n, AttributeNames.orderEntity).toLowerCase() : '';

  for (const other of activeDescendants(root)) {
    if (other !== node && other.tagName === node.tagName && other.parent === node.parent && entityOf(other) === entityOf(node)) {
      const name = valueOf(other, attributeName);
      if (name) used.add(name.toLowerCase());
    }
  }

  // The name the node holds itself stays selectable
  used.delete(valueOf(node, attributeName).toLowerCase());
  return used;
}

/** True when the query groups or aggregates: one column under several aliases is normal there. */
export function isAggregateQuery(root: QueryNode): boolean {
  return isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));
}

function valueOf(node: QueryNode | undefined, attributeName: string): string {
  return (node?.findAttribute(attributeName)?.value$.value ?? '').trim();
}
