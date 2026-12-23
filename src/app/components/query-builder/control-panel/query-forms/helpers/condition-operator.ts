import { Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { offersAnother } from '../../../models/add-another';
import { AttributeData } from '../../../models/constants/attribute-data';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { isFilteringLink } from '../../../models/filtering-link';
import { NodeTag } from '../../../models/node-types';
import { QueryNode } from '../../../models/query-node';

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

/** Whether "Add another" applies to the node (see offersAnother). */
export function canAddSiblingNode(node: QueryNode): boolean {
  const parent = node.parent;
  return offersAnother(node.tagName as NodeTag, parent ? { takesValues: takesValueNodes(parent), onlyFilters: isFilteringLink(parent) } : null);
}
