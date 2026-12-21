import { Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { AttributeData } from '../../../models/constants/attribute-data';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { QueryNode } from '../../../models/query-node';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { isFilteringLink } from '../../../models/filtering-link';

/** The operator of a condition node, as it changes; empty while the node has none. */
export function conditionOperator$(condition: QueryNode): Observable<string> {
  return condition.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === AttributeData.Condition.Operator.EditorName)),
    switchMap(attribute => attribute ? attribute.value$ : of(''))
  );
}

/** Value nodes belong only to a condition whose operator takes several values. */
export function takesValueNodes(condition: QueryNode): boolean {
  const operator = condition.findAttribute(AttributeData.Condition.Operator.EditorName)?.value$.value;
  return FilterStaticData.isMultiValueOperator(operator ?? '');
}

const COLUMN_TAGS: string[] = [QueryNodeData.Attribute.TagName, QueryNodeData.AllAttributes.TagName, QueryNodeData.Order.TagName];

/**
 * Whether "Add another" applies to the node: not to the entity, to a value only under a multi-value condition,
 * and not to a column or an order of a link that only filters (it would be one more error).
 */
export function canAddSiblingNode(node: QueryNode): boolean {
  if (node.tagName === QueryNodeData.Value.TagName && node.parent) return takesValueNodes(node.parent);
  if (COLUMN_TAGS.includes(node.tagName) && node.parent && isFilteringLink(node.parent)) return false;
  return node.tagName !== QueryNodeData.Entity.TagName;
}
