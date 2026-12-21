import { Observable, combineLatest, of } from 'rxjs';
import { distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';
import { QueryNode } from '../../../models/query-node';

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

function valueOf$(node: QueryNode, attributeName: string): Observable<string> {
  return node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === attributeName)),
    distinctUntilChanged(),
    switchMap(attribute => attribute ? attribute.value$ : of('')),
    map(value => (value ?? '').trim())
  );
}

/** The hint for the column of an order. `columns$` is the list the Attribute field already shows. */
export function orderSortHint$(node: QueryNode, columns$: Observable<AttributeModel[]>): Observable<string | null> {
  return combineLatest([
    valueOf$(node, AttributeNames.orderAttribute),
    valueOf$(node.getRootNode(), AttributeNames.rootUseRawOrderBy),
    columns$
  ]).pipe(
    map(([column, rawOrderBy, columns]) => {
      const type = columns.find(candidate => candidate.logicalName.toLowerCase() === column.toLowerCase())?.attributeType;
      return orderSortHint(type, isFetchXmlTrue(rawOrderBy));
    }),
    distinctUntilChanged()
  );
}
