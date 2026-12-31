import { Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';

const CHOICE_TYPES: string[] = [AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS];
const LOOKUP_TYPES: string[] = [AttributeType.LOOKUP, AttributeType.CUSTOMER, AttributeType.OWNER];

const CHOICE_BY_LABEL = 'Sorted by label, in your language. To sort by number, turn on "Sort choices by number" in Fetch, Advanced Options';
const CHOICE_BY_NUMBER = 'Sorted by number, as set in Fetch, Advanced Options';
const LOOKUP_BY_NAME = 'Sorted by the name of the related record';

/** How Dataverse sorts a column of this type, or null when there is nothing to say (other types, unknown column). */
export function orderSortHint(columnType: string | null | undefined, sortChoicesByNumber: boolean): string | null {
  const type = columnType ?? '';
  if (CHOICE_TYPES.includes(type)) {
    return sortChoicesByNumber ? CHOICE_BY_NUMBER : CHOICE_BY_LABEL;
  }
  return LOOKUP_TYPES.includes(type) ? LOOKUP_BY_NAME : null;
}

const textOf = (node: ModelNode | undefined, attributeName: string): string => ((node && attributeValue(node, attributeName)) ?? '').trim();

/** The hint for the column of an order. `columns$` is the list the Attribute field already shows. */
export function orderSortHint$(tree$: Observable<ModelNode>, orderId: string, columns$: Observable<AttributeModel[]>): Observable<string | null> {
  return combineLatest([tree$, columns$]).pipe(
    map(([tree, columns]) => {
      const column = textOf(indexOf(tree).byId.get(orderId), AttributeNames.orderAttribute);
      const type = columns.find(candidate => candidate.logicalName.toLowerCase() === column.toLowerCase())?.attributeType;
      return orderSortHint(type, isFetchXmlTrue(textOf(tree, AttributeNames.rootUseRawOrderBy)));
    }),
    distinctUntilChanged()
  );
}
