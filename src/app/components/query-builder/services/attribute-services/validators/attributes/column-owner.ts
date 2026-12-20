import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { QueryNode } from '../../../../models/query-node';
import { findLinkEntityByEntityName } from '../../../../control-panel/query-forms/helpers/entity-metadata';

/**
 * The entity the `entityname` of a condition or an order refers to, or null when the tree has none.
 * The link-entity with that alias comes first (see findLinkEntityByEntityName). Dataverse also runs an
 * `entityname` that is the name of the main entity, or of a link-entity that has an alias: they come next.
 */
export function findEntityNamedBy(node: QueryNode, entityName: string): QueryNode | null {
  const link = findLinkEntityByEntityName(node, entityName);
  if (link) {
    return link;
  }

  for (let candidate = node.getRootNode(); candidate; candidate = candidate.next) {
    const isEntity = candidate.nodeName === QueryNodeData.Entity.NodeName || candidate.nodeName === QueryNodeData.Link.NodeName;
    if (isEntity && candidate.findAttribute(AttributeNames.entityName)?.value$.value === entityName) {
      return candidate;
    }
  }
  return null;
}
