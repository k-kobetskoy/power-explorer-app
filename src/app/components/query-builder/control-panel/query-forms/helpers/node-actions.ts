/** What the toolbar over a form offers for its node. */
import { AttributeNames } from '../../../models/constants/attribute-names';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { isFilteringSite } from '../../../models/filtering-link';
import { NODE_TYPES, canBeTurnedOff } from '../../../models/node-types';
import { canAddAnotherOf } from '../../../core/add-another';
import { entityNamesOf } from '../../../core/entity-names';
import { attributeValue } from '../../../core/model-node';
import { TreeIndex } from '../../../core/tree-index';

/** A link that only filters the parent rows has no columns and no order to add. */
const FILTERING_LINK_ACTIONS = [QueryNodeData.Filter.NodeName, 'Link'];

/** The button is left out to keep the other buttons visible at the minimum panel width. The XML still takes <all-attributes/>. */
const HIDDEN_ACTIONS = [QueryNodeData.AllAttributes.NodeName];

/** The names of the "add" buttons of the node, in the order of the buttons. */
export function addActionsOf(index: TreeIndex, id: string): string[] {
  const node = index.byId.get(id)!;
  // The fetch takes one entity
  if (node.tag === 'fetch' && node.children.some(child => child.tag === 'entity')) return [];

  const actions = QueryNodeData.getNodeData(NODE_TYPES[node.tag].label).Actions;
  if (node.tag === 'condition' && !FilterStaticData.isMultiValueOperator(attributeValue(node, AttributeNames.conditionOperator) ?? '')) {
    return actions.filter(action => action !== QueryNodeData.Value.NodeName);
  }
  if (isFilteringSite(entityNamesOf(index).siteOf(node))) {
    return actions.filter(action => FILTERING_LINK_ACTIONS.includes(action));
  }
  return actions.filter(action => !HIDDEN_ACTIONS.includes(action));
}

export interface OwnActions {
  readonly off: boolean;
  readonly canTurnOff: boolean;
  readonly canAddAnother: boolean;
  /** The label of the node type, as "Link Entity". */
  readonly label: string;
  readonly parentId: string | undefined;
}

/** The buttons of the node itself. */
export function ownActionsOf(index: TreeIndex, id: string): OwnActions {
  const node = index.byId.get(id)!;
  return {
    off: !!node.disabled,
    canTurnOff: canBeTurnedOff(node.tag),
    canAddAnother: canAddAnotherOf(index)(id),
    label: NODE_TYPES[node.tag].label,
    parentId: index.parentOf.get(id)?.id
  };
}
