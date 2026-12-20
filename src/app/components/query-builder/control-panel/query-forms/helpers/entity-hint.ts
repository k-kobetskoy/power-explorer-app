import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { QueryNode } from '../../../models/query-node';
import { linksNamedBy, mainEntityName } from '../../../services/attribute-services/validators/attributes/column-owner';
import { linkReference } from './entity-choices';

const MAIN_ENTITY = 'the main entity';

/** The nearest link-entity above a node, whatever stands between them. */
function enclosingLink(node: QueryNode): QueryNode | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.nodeName === QueryNodeData.Link.NodeName) {
      return parent;
    }
  }
  return null;
}

/**
 * What a filter, a condition or an order should tell the user about the link-entity it sits in, or null.
 * An outer link applies its filter to the join, so it does not remove rows of the main entity.
 * An order of a link-entity always comes after the orders of the main entity.
 * Both are explanations, not warnings. A node that has its own Entity needs neither.
 */
export function entityHint(node: QueryNode): string | null {
  const isOrder = node.tagName === QueryNodeData.Order.TagName;
  if ((isOrder || node.tagName === QueryNodeData.Condition.TagName) && node.findAttribute(AttributeNames.conditionEntity)?.value$.value) {
    return null;
  }

  const link = enclosingLink(node);
  if (!link || !linksNamedBy(node).includes(link)) {
    return null;
  }
  if (!isOrder && link.findAttribute(AttributeNames.linkType)?.value$.value?.trim() !== 'outer') {
    return null;
  }

  const main = mainEntityName(node) || MAIN_ENTITY;
  const reference = linkReference(link, node);
  const entitySet = reference ? `Entity set to ${reference}.` : 'Entity set to this link. Set an alias on the link first.';

  return isOrder
    ? `Applied after the orders of ${main}. To sort by this column earlier, add an order to ${main} with ${entitySet}`
    : `Applied during the outer join, so it does not remove ${main} rows. To filter them, add a condition to a filter of ${main} with ${entitySet}`;
}
