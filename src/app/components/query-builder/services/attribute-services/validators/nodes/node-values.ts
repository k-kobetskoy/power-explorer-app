import { Observable, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { isFetchXmlTrue } from '../../../../models/fetch-xml-boolean';
import { QueryNode } from '../../../../models/query-node';

/** The trimmed value of an attribute of the node; empty while the node has no such attribute. A number input writes a number. */
export function valueOf$(node: QueryNode, attributeName: string): Observable<string> {
  return node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === attributeName)),
    distinctUntilChanged(),
    switchMap(attribute => attribute ? attribute.value$ : of('')),
    map(value => String(value ?? '').trim()),
    distinctUntilChanged()
  );
}

/** Whether the query is an aggregate query: a missing `aggregate` on the Fetch node is the same as `false`. */
export function isAggregateQuery$(node: QueryNode): Observable<boolean> {
  return valueOf$(node.getRootNode(), AttributeNames.rootAggregate).pipe(map(isFetchXmlTrue));
}
