import { Observable, of } from 'rxjs';
import { distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';

/** True while the entity name of a node is not valid because the check could not be made, not because the name is wrong. */
export function entityNameCouldNotBeChecked$(entityNode: QueryNode | null): Observable<boolean> {
  if (!entityNode) {
    return of(false);
  }

  return entityNode.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === AttributeNames.entityName) ?? null),
    distinctUntilChanged(),
    switchMap(nameAttribute => nameAttribute
      ? nameAttribute.validationResult$.pipe(map(result => !result.isValid && !!result.couldNotCheck))
      : of(false)),
    distinctUntilChanged()
  );
}
