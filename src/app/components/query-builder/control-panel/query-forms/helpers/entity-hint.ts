import { entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { TreeIndex, indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { linkReference } from './entity-choices';

const MAIN_ENTITY = 'the main entity';

/** The nearest link-entity above a node, whatever stands between them. */
function enclosingLink(index: TreeIndex, node: ModelNode): ModelNode | null {
  for (let parent = index.parentOf.get(node.id); parent; parent = index.parentOf.get(parent.id)) {
    if (parent.tag === 'link-entity') {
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
export function entityHint(tree: ModelNode, id: string): string | null {
  const index = indexOf(tree);
  const node = index.byId.get(id);
  if (!node) {
    return null;
  }

  const isOrder = node.tag === 'order';
  if ((isOrder || node.tag === 'condition') && attributeValue(node, AttributeNames.conditionEntity)) {
    return null;
  }

  const link = enclosingLink(index, node);
  if (!link || !entityNamesOf(index).linksNamedBy(node).includes(link)) {
    return null;
  }
  if (!isOrder && attributeValue(link, AttributeNames.linkType)?.trim() !== 'outer') {
    return null;
  }

  const main = (index.main && attributeValue(index.main, AttributeNames.entityName)) || MAIN_ENTITY;
  const reference = linkReference(index, node, link);
  const fix = attributeValue(link, AttributeNames.linkAlias) ? 'Give the link another alias first.' : 'Set an alias on the link first.';
  const entitySet = reference ? `Entity set to ${reference}.` : `Entity set to this link. ${fix}`;

  return isOrder
    ? `Applied after the orders of ${main}. To sort by this column earlier, add an order to ${main} with ${entitySet}`
    : `Applied during the outer join, so it does not remove ${main} rows. To filter them, add a condition to a filter of ${main} with ${entitySet}`;
}
