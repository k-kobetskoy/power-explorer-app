import { Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { AttributeData } from '../../../models/constants/attribute-data';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { QueryNode } from '../../../models/query-node';
import { QueryNodeData } from '../../../models/constants/query-node-data';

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
  return FilterStaticData.isMultiValueOperator(operator);
}

/** Whether "Add another" applies to the node: not to the entity, and to a value only under a multi-value condition. */
export function canAddSiblingNode(node: QueryNode): boolean {
  if (node.tagName === QueryNodeData.Value.TagName && node.parent) return takesValueNodes(node.parent);
  return node.tagName !== QueryNodeData.Entity.TagName;
}
