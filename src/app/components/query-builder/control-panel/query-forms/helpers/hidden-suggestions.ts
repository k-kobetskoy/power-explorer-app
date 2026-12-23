import { Observable, combineLatest, map } from 'rxjs';
import { DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { QueryStore } from '../../../store/query-store';

/**
 * Names the list of an attribute or order node should not offer: the ones its neighbours already use.
 * Empty unless the setting is Hide; attributes of an aggregate query are never filtered, because one column
 * under several aliases is normal there.
 */
export function hiddenSuggestions$(store: QueryStore, duplicates: DuplicateAttributesService, nodeId: string): Observable<ReadonlySet<string>> {
  const none: ReadonlySet<string> = new Set<string>();

  return combineLatest([store.tree$, duplicates.mode$]).pipe(
    map(([tree, mode]) => mode === 'hide' ? usedSiblingNames(tree, nodeId) : none)
  );
}

/** Names already taken by the other nodes of the same kind under the same entity, lower case. */
export function usedSiblingNames(tree: ModelNode, nodeId: string): Set<string> {
  const { byId, parentOf, active } = indexOf(tree);
  const node = byId.get(nodeId);
  const used = new Set<string>();
  if (!node || (node.tag === 'attribute' && isFetchXmlTrue(valueOf(tree, AttributeNames.rootAggregate)))) {
    return used;
  }

  const isOrder = node.tag === 'order';
  const attributeName = isOrder ? AttributeNames.orderAttribute : AttributeNames.attributeName;
  // An order column of a link-entity (entityname) is another column than the same name of the entity
  const entityOf = (n: ModelNode) => isOrder ? valueOf(n, AttributeNames.orderEntity).toLowerCase() : '';

  for (const other of active) {
    if (other !== node && other.tag === node.tag && parentOf.get(other.id) === parentOf.get(node.id) && entityOf(other) === entityOf(node)) {
      const name = valueOf(other, attributeName);
      if (name) used.add(name.toLowerCase());
    }
  }

  // The name the node holds itself stays selectable
  used.delete(valueOf(node, attributeName).toLowerCase());
  return used;
}

function valueOf(node: ModelNode, attributeName: string): string {
  return (attributeValue(node, attributeName) ?? '').trim();
}
