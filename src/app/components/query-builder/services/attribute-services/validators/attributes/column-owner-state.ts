import { Observable, distinctUntilChanged, map, merge, of, switchMap } from 'rxjs';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNode } from '../../../../models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { findEntityNamedBy } from './column-owner';

/** The entity a column belongs to: the one `entityname` names, or the parent entity when there is no `entityname`. */
export interface ColumnOwner {
  entity: QueryNode | null;
  /** The `entityname` that no entity answers to. */
  unknownName?: string;
}

export type OwnerState =
  | { problem: string }
  | { unresolved: true }
  /** `couldNotCheck`: the name is not valid because the check failed, not because the name is wrong. */
  | { isValid: boolean; entityLogicalName: string; couldNotCheck?: boolean };

/**
 * Follows the owner of the column of a condition or an order. The owner is found again on every tree change,
 * but acted on only when it is another one.
 */
export function columnOwnerState$(node: QueryNode, nodeTree: NodeTreeService): Observable<OwnerState> {
  const entityNameValue$ = node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === AttributeNames.conditionEntity)),
    distinctUntilChanged(),
    switchMap(entityNameAttribute => entityNameAttribute ? entityNameAttribute.value$ : of(''))
  );

  // The link-entity is another node: only the tree reports that it is added, removed or renamed
  return merge(entityNameValue$, nodeTree.treeChanged$).pipe(
    map((): ColumnOwner => findOwner(node)),
    distinctUntilChanged((a, b) => a.entity === b.entity && a.unknownName === b.unknownName),
    switchMap(owner => ownerStateOf$(owner))
  );
}

export function findOwner(node: QueryNode): ColumnOwner {
  const entityName = node.findAttribute(AttributeNames.conditionEntity)?.value$.value;
  if (!entityName) {
    return { entity: node.getParentEntity() };
  }
  const entity = findEntityNamedBy(node, entityName);
  return entity ? { entity } : { entity: null, unknownName: entityName };
}

/** The name of the owner and whether it is valid, followed while the owner has a name attribute. */
export function ownerStateOf$(owner: ColumnOwner): Observable<OwnerState> {
  if (owner.unknownName !== undefined) {
    return of({ unresolved: true });
  }
  if (!owner.entity) {
    return of({ problem: 'Please setup a parent entity' });
  }

  return owner.entity.attributes$.pipe(
    switchMap(attributes => {
      const nameAttribute = attributes.find(attribute => attribute.editorName === AttributeNames.entityName);
      if (!nameAttribute) {
        return of({ problem: 'Please setup a parent entity' });
      }
      // The name is read when its validation result arrives, so the two always belong together
      return nameAttribute.validationResult$.pipe(
        map((result): OwnerState => ({
          isValid: result.isValid,
          entityLogicalName: nameAttribute.value$.value,
          ...(result.couldNotCheck && { couldNotCheck: true })
        }))
      );
    })
  );
}
